#!/usr/bin/env node
/**
 * Data import script for the self-hosted budgeting app.
 *
 * Usage: node scripts/import.js <export-dir>
 *        npm run import -- <export-dir>
 *
 * Reads an export directory (JSON preferred, CSV fallback for transactions) and
 * imports it into the app database opened via server/src/db.js (openDb()).
 *
 * Idempotent: re-running the same export imports 0 new rows. Natural keys:
 *   transactions -> external_id (synthesized `import:{accountKey}:{date}:{amountCents}:{merchantKey}`
 *                 when the export row has no externalId)
 *   accounts     -> (institution, lastFour, name)
 *   budgets      -> (categoryKey, period)
 *   categories   -> key
 *   merchant_rules -> merchantKey
 *   projects     -> (name, date)
 *   refund_links -> (refund_tx_id, original_tx_id)
 *
 * The script introspects the live schema (sqlite_master + PRAGMA table_info) and
 * maps logical fields onto actual column names, so it stays valid even if the
 * backend renames tables/columns between camelCase and snake_case.
 */

import fs from 'node:fs';
import path from 'node:path';
import { openDb } from '../server/src/db.js';

// ---------------------------------------------------------------------------
// merchant key normalization
// ---------------------------------------------------------------------------

// Fallback copy of the backend rule, used only when server/src/db.js does not
// export normalizeMerchant (the server's version is preferred and also
// uppercases the result — this local copy does not). Rule: trim, collapse
// whitespace, strip a leading digit-run only when it is followed directly by
// a letter. Manual char scan, no regex.
//   "123456ACME PYT" -> "ACME PYT"
//   "7-Eleven"       -> "7-Eleven" (digit followed by '-', not a letter)
export function normKey(name) {
  if (name === null || name === undefined) return '';
  let s = String(name).trim();

  // collapse whitespace runs (manual scan)
  let collapsed = '';
  let prevWasSpace = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const isWs = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
    if (isWs) {
      if (!prevWasSpace) collapsed += ' ';
      prevWasSpace = true;
    } else {
      collapsed += ch;
      prevWasSpace = false;
    }
  }
  s = collapsed;

  // strip leading digit run only when followed by a letter
  let i = 0;
  while (i < s.length && s[i] >= '0' && s[i] <= '9') i++;
  if (i > 0 && i < s.length) {
    const c = s[i];
    const isLetter = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
    if (isLetter) s = s.slice(i).trim();
  }
  return s;
}

let normalizeMerchant = normKey;
let normKeySource = 'local normKey (server/src/db.js does not export normalizeMerchant)';
try {
  const dbModule = await import('../server/src/db.js');
  if (typeof dbModule.normalizeMerchant === 'function') {
    normalizeMerchant = dbModule.normalizeMerchant;
    normKeySource = 'server/src/db.js normalizeMerchant';
  }
} catch {
  // keep local copy
}

// ---------------------------------------------------------------------------
// schema introspection helpers
// ---------------------------------------------------------------------------

function tableColumns(db, table) {
  // PRAGMA table_info cannot be parameter-bound safely for the name; the table
  // name comes from sqlite_master so it is trusted.
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((r) => r.name);
}

// Find the first table whose name matches any candidate (exact, case-insensitive).
function findTable(db, candidates, availableTables) {
  const lower = new Map(availableTables.map((t) => [t.toLowerCase(), t]));
  for (const cand of candidates) {
    if (lower.has(cand.toLowerCase())) return lower.get(cand.toLowerCase());
  }
  return null;
}

// Pick the first candidate column name present in the table.
function pickColumn(columns, candidates) {
  const set = new Set(columns);
  for (const c of candidates) {
    if (set.has(c)) return c;
  }
  return null;
}

// Insert a row using only columns that exist. logical is { logicalField: value },
// fieldCandidates is { logicalField: [candidateColumnNames...] }.
// NULL/undefined handling is schema-driven: a null bound to a NOT NULL column
// with a DEFAULT is omitted (the default applies); a NOT NULL column without a
// default gets a type-appropriate zero value.
const tableInfoCache = new Map();
function getTableInfo(db, table) {
  if (!tableInfoCache.has(table)) {
    const m = new Map();
    // table name comes from sqlite_master, so it is trusted here
    for (const r of db.prepare(`PRAGMA table_info("${table}")`).all()) {
      m.set(r.name, { notnull: r.notnull === 1, dflt: r.dflt_value, type: (r.type || '').toUpperCase() });
    }
    tableInfoCache.set(table, m);
  }
  return tableInfoCache.get(table);
}

function typeDefault(type) {
  if (type.includes('INT')) return 0;
  if (type.includes('CHAR') || type.includes('TEXT') || type.includes('CLOB')) return '';
  if (type.includes('REAL') || type.includes('FLOA') || type.includes('DOUB')) return 0;
  return null;
}

function insertRow(db, table, columns, logical, fieldCandidates) {
  const info = getTableInfo(db, table);
  const cols = [];
  const vals = [];
  for (const [field, value] of Object.entries(logical)) {
    if (value === undefined) continue;
    const col = pickColumn(columns, fieldCandidates[field] || [field]);
    if (!col) continue;
    const ci = info.get(col);
    let v = value;
    if (v === null && ci && ci.notnull) {
      if (ci.dflt !== null && ci.dflt !== undefined) continue; // omit -> DEFAULT applies
      v = typeDefault(ci.type); // NOT NULL, no default -> zero value
      if (v === null) continue;
    }
    cols.push(`"${col}"`);
    vals.push(v);
  }
  if (cols.length === 0) return null;
  const placeholders = cols.map(() => '?').join(', ');
  const info2 = db.prepare(`INSERT INTO "${table}" (${cols.join(', ')}) VALUES (${placeholders})`).run(...vals);
  return info2.lastInsertRowid;
}

// ---------------------------------------------------------------------------
// export loading
// ---------------------------------------------------------------------------

function readJsonFile(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

// Minimal lenient CSV parser: handles quoted fields, embedded commas, \r\n.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else if (ch === '\r') {
      // ignore; \n handles the break
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  // drop trailing empty row
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  return rows;
}

function truthy(v) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0 || v === null || v === undefined) return false;
  const s = String(v).trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 't'].includes(s);
}

function loadTransactions(exportDir) {
  const jsonPath = path.join(exportDir, 'transactions.json');
  const csvPath = path.join(exportDir, 'transactions.csv');
  if (fs.existsSync(jsonPath)) {
    const data = readJsonFile(jsonPath);
    const arr = Array.isArray(data) ? data : data.transactions;
    if (!Array.isArray(arr)) throw new Error('transactions.json must be an array (or {transactions:[...]})');
    // Normalize snake_case / legacy variants to the canonical logical shape.
    const normalized = arr.map((t) => ({
      id: t.id,
      accountId: t.accountId ?? t.account_id,
      accountName: t.accountName || t.account,
      institution: t.institution,
      lastFour: t.lastFour || t.last_four,
      date: t.date || t.occurred_on || t.occurredOn,
      merchant: t.merchant || t.description,
      merchantKey: t.merchantKey || t.merchant_key,
      amountCents: t.amountCents ?? t.amount_cents,
      kind: t.kind,
      categoryKey: t.categoryKey || t.category_key || t.category,
      reimbursable: t.reimbursable,
      pending: t.pending,
      projectId: t.projectId ?? t.project_id,
      projectName: t.projectName || t.project_name,
      projectIds: t.project_ids || t.projectIds,
      externalId: t.externalId || t.external_id,
      plaidId: t.plaidId || t.plaid_id,
      notes: t.notes || t.note || t.memo,
    }));
    return { rows: normalized, source: 'transactions.json' };
  }
  if (fs.existsSync(csvPath)) {
    const rows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
    if (rows.length < 2) throw new Error('transactions.csv has no data rows');
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (name) => header.indexOf(name);
    const out = [];
    for (let r = 1; r < rows.length; r++) {
      const cells = rows[r];
      const get = (name) => {
        const i = idx(name);
        return i >= 0 ? (cells[i] ?? '').trim() : '';
      };
      const amountCad = parseFloat(get('amount_cad'));
      const date = get('date');
      // lenient: skip rows with missing/unparseable date or amount
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(amountCad)) continue;
      // CSV amount_cad may be signed (negative = expense); store non-negative
      // cents and let `kind` carry the direction, matching the JSON convention.
      out.push({
        date,
        accountName: get('account'),
        merchant: get('merchant'),
        amountCents: Math.round(Math.abs(amountCad) * 100),
        kind: (get('kind') || (amountCad < 0 ? 'expense' : 'income')).toLowerCase(),
        categoryKey: get('category'),
        reimbursable: truthy(get('reimbursable')),
        pending: truthy(get('pending')),
        notes: get('notes') || undefined,
      });
    }
    return { rows: out, source: 'transactions.csv' };
  }
  throw new Error('Neither transactions.json nor transactions.csv found in export dir');
}

function loadRawJson(exportDir, name) {
  const p = path.join(exportDir, name);
  if (!fs.existsSync(p)) return null;
  return readJsonFile(p);
}

// --- export-shape normalizers: accept both the documented layout and legacy
// snake_case / wrapped variants ---

function fmtSyncAt(v) {
  if (!v) return v;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) {
    const d = new Date(Number(v));
    if (!Number.isNaN(d.getTime())) {
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }
  }
  return String(v);
}

function normalizeAccounts(raw) {
  return (raw || []).map((a) => ({
    id: a.id,
    name: a.name,
    institution: a.institution,
    lastFour: a.lastFour || a.last_four,
    kind: mapAccountKind(a.kind),
    isManual: a.isManual ?? a.is_manual,
    balanceCents: a.balanceCents ?? a.balance_cents,
    limitCents: a.limitCents ?? a.limit_cents,
    lastSyncAt: fmtSyncAt(a.lastSyncAt || a.last_synced_at),
    archived: a.archived ?? a.is_archived,
  }));
}

// Backend accounts.kind CHECK is ('credit','cash','other'); map legacy labels.
function mapAccountKind(k) {
  const s = String(k || '').toLowerCase();
  if (s === 'credit') return 'credit';
  if (s === 'cash' || s === 'checking' || s === 'chequing' || s === 'savings' || s === 'saving') return 'cash';
  if (s === 'other' || s === '') return s === '' ? undefined : 'other';
  warn(`unknown account kind "${k}"; storing as 'other'`);
  return 'other';
}

function normalizeBudgets(raw) {
  if (!raw) return [];
  // documented: array; real export: {budgets: [...], budget_settings: [...]}
  // (budget_settings rows use `cadence` instead of `period`)
  const arr = Array.isArray(raw)
    ? raw
    : (raw.budgets && raw.budgets.length ? raw.budgets : (raw.budget_settings || []));
  return arr.map((b) => ({
    categoryKey: b.categoryKey || b.category_key,
    period: b.period || b.cadence,
    limitCents: b.limitCents ?? b.limit_cents,
  })).filter((b) => b.categoryKey && b.period);
}

function normalizeCategories(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .map((c) => ({ key: c.key, label: c.label || c.name_en || c.name, emoji: c.emoji }))
    .filter((c) => c.key);
}

function normalizeRules(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr.map((r) => ({
    merchantKey: r.merchantKey || r.merchant_key,
    merchant: r.merchant,
    categoryKey: r.categoryKey || r.category_key || r.category,
  }));
}

function normalizeRefunds(raw) {
  const out = [];
  for (const l of raw || []) {
    if (l.refundTxId !== undefined || l.originalTxId !== undefined) {
      out.push({ refundTxId: l.refundTxId, originalTxId: l.originalTxId });
      continue;
    }
    // real export shape {transactionId, linkedTransactionId, refundRole}: each
    // pair is emitted twice (refund->original and original->refund); keep the
    // refund->original direction only.
    if (l.refundRole === 'refund') {
      out.push({ refundTxId: l.transactionId, originalTxId: l.linkedTransactionId });
    }
  }
  return out;
}

function normalizeProjects(raw) {
  if (!raw) return { projects: [], links: new Map() };
  const arr = Array.isArray(raw) ? raw : (raw.projects || []);
  const projects = arr.map((p) => ({
    id: p.id,
    name: p.name,
    date: p.date || p.project_date,
    archived: p.archived ?? p.is_archived,
  }));
  // real export also ships the transaction<->project join rows
  const links = new Map(); // String(txExportId) -> [projectExportId, ...]
  const joins = (!Array.isArray(raw) && raw.transaction_projects) || [];
  for (const j of joins) {
    const k = String(j.transaction_id ?? j.transactionId);
    if (!links.has(k)) links.set(k, []);
    links.get(k).push(j.project_id ?? j.projectId);
  }
  return { projects, links };
}

// ---------------------------------------------------------------------------
// import
// ---------------------------------------------------------------------------

const summary = {
  categories: { inserted: 0, skipped: 0 },
  accounts: { inserted: 0, skipped: 0 },
  projects: { inserted: 0, skipped: 0 },
  transactions: { inserted: 0, skipped: 0 },
  budgets: { inserted: 0, skipped: 0 },
  merchant_rules: { inserted: 0, skipped: 0 },
  refund_links: { inserted: 0, skipped: 0 },
};
const warnings = [];
function warn(msg) { warnings.push(msg); console.warn('  WARNING: ' + msg); }

function boolInt(v) { return v ? 1 : 0; }

function main() {
  const exportDir = process.argv[2];
  if (!exportDir) {
    console.error('Usage: node scripts/import.js <export-dir>');
    process.exit(1);
  }
  const dir = path.resolve(exportDir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error(`FATAL: export dir not found: ${dir}`);
    process.exit(1);
  }

  // --- load export ---
  let txRows, txSource;
  try {
    ({ rows: txRows, source: txSource } = loadTransactions(dir));
  } catch (e) {
    console.error('FATAL: ' + e.message);
    process.exit(1);
  }
  const accountsExp = normalizeAccounts(loadRawJson(dir, 'accounts.json'));
  const budgetsExp = normalizeBudgets(loadRawJson(dir, 'budgets.json'));
  const categoriesExp = normalizeCategories(loadRawJson(dir, 'categories.json'));
  const rulesExp = normalizeRules(loadRawJson(dir, 'merchant_rules.json'));
  const refundsExp = normalizeRefunds(loadRawJson(dir, 'refund_links.json'));
  const { projects: projectsExp, links: txProjectLinks } = normalizeProjects(loadRawJson(dir, 'projects.json'));

  console.log(`Importing from ${dir} (transactions via ${txSource})`);
  console.log(`merchantKey normalization: ${normKeySource}`);

  // --- open db + introspect ---
  const db = openDb();
  const availableTables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
  ).all().map((r) => r.name);

  const T = {
    categories: findTable(db, ['categories', 'category'], availableTables),
    accounts: findTable(db, ['accounts', 'account'], availableTables),
    projects: findTable(db, ['projects', 'project'], availableTables),
    transactions: findTable(db, ['transactions', 'transaction', 'txs', 'entries'], availableTables),
    budgets: findTable(db, ['budgets', 'budget'], availableTables),
    merchant_rules: findTable(db, ['merchant_rules', 'merchant_rule', 'category_rules', 'merchant_categories', 'rules'], availableTables),
    refund_links: findTable(db, ['refund_links', 'refund_link', 'refunds'], availableTables),
  };

  if (!T.transactions) {
    console.error('FATAL: no transactions table found in database schema');
    process.exit(1);
  }
  const txCols = tableColumns(db, T.transactions);
  const externalIdCol = pickColumn(txCols, ['external_id', 'externalId', 'externalID']);
  if (!externalIdCol) {
    console.error('FATAL: transactions table has no external_id column (needed for idempotency)');
    process.exit(1);
  }

  const cols = {};
  for (const [k, t] of Object.entries(T)) cols[k] = t ? tableColumns(db, t) : [];

  // Field candidate maps: logical field -> possible column names.
  const F = {
    categories: {
      key: ['key', 'category_key', 'categoryKey'],
      label: ['label', 'name', 'title'],
      emoji: ['emoji', 'icon'],
    },
    accounts: {
      name: ['name', 'account_name', 'label'],
      institution: ['institution', 'bank', 'provider'],
      lastFour: ['last_four', 'lastFour', 'last4'],
      kind: ['kind', 'type', 'account_type'],
      isManual: ['is_manual', 'isManual', 'manual'],
      balanceCents: ['balance_cents', 'balanceCents', 'balance'],
      limitCents: ['limit_cents', 'limitCents', 'credit_limit'],
      lastSyncAt: ['last_sync_at', 'lastSyncAt', 'synced_at'],
      archived: ['archived', 'is_archived'],
    },
    projects: {
      name: ['name', 'title', 'project_name'],
      date: ['date', 'project_date', 'created_date', 'start_date'],
      archived: ['archived', 'is_archived'],
    },
    transactions: {
      accountId: ['account_id', 'accountId'],
      date: ['date', 'txn_date', 'posted_date'],
      merchant: ['merchant', 'merchant_name', 'name', 'description'],
      merchantKey: ['merchant_key', 'merchantKey'],
      amountCents: ['amount_cents', 'amountCents', 'amount'],
      kind: ['kind', 'type', 'direction'],
      categoryKey: ['category_key', 'categoryKey', 'category'],
      reimbursable: ['reimbursable', 'is_reimbursable'],
      pending: ['pending', 'is_pending'],
      projectId: ['project_id', 'projectId'],
      externalId: ['external_id', 'externalId', 'externalID'],
      plaidId: ['plaid_id', 'plaidId', 'plaidID'],
      notes: ['notes', 'note', 'memo'],
    },
    budgets: {
      categoryKey: ['category_key', 'categoryKey', 'category'],
      period: ['period', 'budget_period'],
      limitCents: ['limit_cents', 'limitCents', 'limit', 'amount_cents', 'amountCents', 'budget_cents'],
    },
    merchant_rules: {
      merchantKey: ['merchant_key', 'merchantKey', 'merchant'],
      categoryKey: ['category_key', 'categoryKey', 'category'],
    },
    refund_links: {
      refundTxId: ['refund_tx_id', 'refundTxId', 'refund_id', 'refund_transaction_id'],
      originalTxId: ['original_tx_id', 'originalTxId', 'original_id', 'original_transaction_id'],
    },
  };

  const runAll = db.transaction(() => {
    // ------------------------------------------------------------------
    // 1. categories (custom only; built-ins already seeded by openDb)
    // ------------------------------------------------------------------
    if (T.categories && categoriesExp.length) {
      const keyCol = pickColumn(cols.categories, F.categories.key);
      const existing = new Set();
      if (keyCol) {
        for (const r of db.prepare(`SELECT "${keyCol}" AS k FROM "${T.categories}"`).all()) {
          existing.add(String(r.k));
        }
      }
      for (const c of categoriesExp) {
        if (!c.key) { warn('category without key skipped'); summary.categories.skipped++; continue; }
        if (existing.has(String(c.key))) { summary.categories.skipped++; continue; }
        insertRow(db, T.categories, cols.categories, { key: c.key, label: c.label, emoji: c.emoji }, F.categories);
        existing.add(String(c.key));
        summary.categories.inserted++;
      }
    } else if (!T.categories && categoriesExp.length) {
      warn('categories.json present but no categories table found; skipped');
      summary.categories.skipped += categoriesExp.length;
    }

    // --------------------------------------------------------------
    // known categories (built-ins seeded by openDb + customs inserted above)
    // --------------------------------------------------------------
    const knownCategories = new Set();
    if (T.categories) {
      const keyCol = pickColumn(cols.categories, F.categories.key);
      if (keyCol) {
        for (const r of db.prepare(`SELECT "${keyCol}" AS k FROM "${T.categories}"`).all()) {
          knownCategories.add(String(r.k));
        }
      }
    }
    const warnedBadCats = new Set();
    const resolveCategory = (key) => {
      if (!key || knownCategories.has(String(key))) return key;
      if (!warnedBadCats.has(key)) {
        warnedBadCats.add(key);
        warn(`unknown category "${key}" not in categories table; remapped to 'other'`);
      }
      return 'other';
    };

    // ------------------------------------------------------------------
    // 2. accounts — match on (institution, lastFour, name)
    // ------------------------------------------------------------------
    const accountDbIdByExportId = new Map(); // String(export id) -> db id
    const accountDbIdByKey = new Map();      // natural key -> db id
    const accountKeyOf = (a) =>
      [a.institution || '', a.lastFour || '', a.name || ''].join('|');

    const ensureAccount = (a) => {
      const key = accountKeyOf(a);
      if (accountDbIdByKey.has(key)) return accountDbIdByKey.get(key);
      let dbId = null;
      if (T.accounts) {
        const nameCol = pickColumn(cols.accounts, F.accounts.name);
        const instCol = pickColumn(cols.accounts, F.accounts.institution);
        const lfCol = pickColumn(cols.accounts, F.accounts.lastFour);
        const conds = [];
        const params = [];
        if (nameCol) { conds.push(`"${nameCol}" = ?`); params.push(a.name || ''); }
        if (instCol) { conds.push(`"${instCol}" = ?`); params.push(a.institution || ''); }
        if (lfCol) { conds.push(`"${lfCol}" = ?`); params.push(a.lastFour || ''); }
        if (conds.length) {
          const row = db.prepare(`SELECT rowid AS id FROM "${T.accounts}" WHERE ${conds.join(' AND ')} LIMIT 1`).get(...params);
          if (row) dbId = row.id;
        }
        if (dbId === null) {
          dbId = insertRow(db, T.accounts, cols.accounts, {
            name: a.name, institution: a.institution, lastFour: a.lastFour,
            kind: a.kind, isManual: a.isManual === undefined ? undefined : boolInt(a.isManual),
            balanceCents: a.balanceCents, limitCents: a.limitCents,
            lastSyncAt: a.lastSyncAt, archived: a.archived === undefined ? undefined : boolInt(a.archived),
          }, F.accounts);
          summary.accounts.inserted++;
        } else {
          summary.accounts.skipped++;
        }
      }
      accountDbIdByKey.set(key, dbId);
      if (a.id !== undefined && a.id !== null) accountDbIdByExportId.set(String(a.id), dbId);
      return dbId;
    };

    for (const a of accountsExp) {
      if (!a.name) { warn('account without name skipped'); summary.accounts.skipped++; continue; }
      ensureAccount(a);
    }

    // helper for transactions that reference accounts by name/institution/lastFour
    const accountRefKeyOf = (t) => [t.institution || '', t.lastFour || '', t.accountName || t.account || ''].join('|');
    const accountDbIdByRefKey = new Map();
    const resolveAccountForTx = (t) => {
      if (t.accountId !== undefined && t.accountId !== null && accountDbIdByExportId.has(String(t.accountId))) {
        return accountDbIdByExportId.get(String(t.accountId));
      }
      const refKey = accountRefKeyOf(t);
      if (accountDbIdByRefKey.has(refKey)) return accountDbIdByRefKey.get(refKey);
      const name = t.accountName || t.account;
      if (!name) return null; // caller warns + skips (account_id is NOT NULL)
      const dbId = ensureAccount({
        name,
        institution: t.institution || '',
        lastFour: t.lastFour || '',
        kind: t.accountKind,
        isManual: true,
      });
      accountDbIdByRefKey.set(refKey, dbId);
      return dbId;
    };

    // ------------------------------------------------------------------
    // 3. projects — natural key (name, date)
    // ------------------------------------------------------------------
    const projectDbIdByName = new Map();
    const projectDbIdByExportId = new Map();
    if (T.projects) {
      const nameCol = pickColumn(cols.projects, F.projects.name);
      const dateCol = pickColumn(cols.projects, F.projects.date);
      const existing = new Map();
      if (nameCol) {
        for (const r of db.prepare(`SELECT rowid AS id, "${nameCol}" AS n${dateCol ? `, "${dateCol}" AS d` : ''} FROM "${T.projects}"`).all()) {
          existing.set([r.n, dateCol ? r.d : ''].join('|'), r.id);
        }
      }
      for (const p of projectsExp) {
        if (!p.name) { warn('project without name skipped'); summary.projects.skipped++; continue; }
        const key = [p.name, p.date || ''].join('|');
        if (existing.has(key)) {
          summary.projects.skipped++;
          if (p.id !== undefined && p.id !== null) projectDbIdByExportId.set(String(p.id), existing.get(key));
          projectDbIdByName.set(p.name, existing.get(key));
          continue;
        }
        const dbId = insertRow(db, T.projects, cols.projects, {
          name: p.name, date: p.date, archived: p.archived === undefined ? undefined : boolInt(p.archived),
        }, F.projects);
        existing.set(key, dbId);
        projectDbIdByName.set(p.name, dbId);
        if (p.id !== undefined && p.id !== null) projectDbIdByExportId.set(String(p.id), dbId);
        summary.projects.inserted++;
      }
    } else if (projectsExp.length) {
      warn('projects.json present but no projects table found; project references on transactions skipped');
    }

    const resolveProjectForTx = (t) => {
      if (!T.projects) return null;
      // candidate project references: single id, project_ids array (tx JSON or
      // the transaction_projects join table), then name
      const idCandidates = [];
      if (t.projectId !== undefined && t.projectId !== null) idCandidates.push(t.projectId);
      for (const pid of t.projectIds || []) idCandidates.push(pid);
      const joined = t.id !== undefined && t.id !== null ? txProjectLinks.get(String(t.id)) : null;
      for (const pid of joined || []) idCandidates.push(pid);
      const resolved = [];
      for (const pid of idCandidates) {
        if (projectDbIdByExportId.has(String(pid))) {
          const dbId = projectDbIdByExportId.get(String(pid));
          if (!resolved.includes(dbId)) resolved.push(dbId);
        }
      }
      if (t.projectName && projectDbIdByName.has(t.projectName)) {
        const dbId = projectDbIdByName.get(t.projectName);
        if (!resolved.includes(dbId)) resolved.push(dbId);
      }
      if (resolved.length > 1) {
        warn(`transaction "${t.merchant}" links to ${resolved.length} projects; keeping the first (single project_id column)`);
      }
      if (resolved.length) return resolved[0];
      if (t.projectName) warn(`transaction "${t.merchant}" references unknown project "${t.projectName}"; left unlinked`);
      else if (idCandidates.length) warn(`transaction "${t.merchant}" references unknown project id(s) ${idCandidates.join(',')}; left unlinked`);
      return null;
    };

    // ------------------------------------------------------------------
    // 4. transactions
    // ------------------------------------------------------------------
    const dbTxIdByExternalId = new Map();
    const dbTxIdByPlaidId = new Map();
    const plaidCol = pickColumn(txCols, F.transactions.plaidId);
    {
      const selCols = [`"${externalIdCol}" AS e`];
      if (plaidCol) selCols.push(`"${plaidCol}" AS p`);
      for (const r of db.prepare(`SELECT rowid AS id, ${selCols.join(', ')} FROM "${T.transactions}"`).all()) {
        if (r.e !== null && r.e !== undefined) dbTxIdByExternalId.set(String(r.e), r.id);
        if (plaidCol && r.p !== null && r.p !== undefined) dbTxIdByPlaidId.set(String(r.p), r.id);
      }
    }
    // export id -> db id (for refund link resolution)
    const dbTxIdByExportId = new Map();
    const dbTxIdByTuple = new Map(); // accountDbId|date|amountCents|merchantKey -> db id
    const tupleOf = (accountDbId, date, amountCents, merchantKey) =>
      [accountDbId, date, amountCents, merchantKey].join('|');
    {
      const mKeyCol = pickColumn(txCols, F.transactions.merchantKey);
      const dateCol = pickColumn(txCols, F.transactions.date);
      const amtCol = pickColumn(txCols, F.transactions.amountCents);
      const acctCol = pickColumn(txCols, F.transactions.accountId);
      if (mKeyCol && dateCol && amtCol) {
        const sel = [`"${mKeyCol}" AS mk`, `"${dateCol}" AS d`, `"${amtCol}" AS a`];
        if (acctCol) sel.push(`"${acctCol}" AS ac`);
        for (const r of db.prepare(`SELECT rowid AS id, ${sel.join(', ')} FROM "${T.transactions}"`).all()) {
          dbTxIdByTuple.set(tupleOf(r.ac ?? '', r.d, r.a, r.mk), r.id);
        }
      }
    }

    for (const t of txRows) {
      if (!t.date || t.amountCents === undefined || t.amountCents === null) {
        warn(`transaction missing date/amount skipped (merchant="${t.merchant || '?'}")`);
        summary.transactions.skipped++;
        continue;
      }
      const merchantKey = t.merchantKey || normalizeMerchant(t.merchant || '');
      const accountDbId = resolveAccountForTx(t);
      if (accountDbId === null || accountDbId === undefined) {
        warn(`transaction on ${t.date} "${t.merchant}" has no resolvable account; skipped (account_id is NOT NULL)`);
        summary.transactions.skipped++;
        continue;
      }
      const accountKey = [t.institution || '', t.lastFour || '', t.accountName || t.account || ''].join('|');
      const externalId = t.externalId || t.plaidId ||
        `import:${accountKey}:${t.date}:${t.amountCents}:${merchantKey}`;

      if (dbTxIdByExternalId.has(String(externalId))) {
        const dbId = dbTxIdByExternalId.get(String(externalId));
        summary.transactions.skipped++;
        if (t.id !== undefined && t.id !== null) dbTxIdByExportId.set(String(t.id), dbId);
        if (t.externalId) dbTxIdByExportId.set(String(t.externalId), dbId);
        if (t.plaidId) dbTxIdByExportId.set(String(t.plaidId), dbId);
        dbTxIdByTuple.set(tupleOf(accountDbId, t.date, t.amountCents, merchantKey), dbId);
        continue;
      }

      const dbId = insertRow(db, T.transactions, txCols, {
        accountId: accountDbId,
        date: t.date,
        merchant: t.merchant,
        merchantKey,
        amountCents: t.amountCents,
        kind: t.kind || 'expense',
        categoryKey: resolveCategory(t.categoryKey),
        reimbursable: t.reimbursable === undefined ? undefined : boolInt(t.reimbursable),
        pending: t.pending === undefined ? undefined : boolInt(t.pending),
        projectId: resolveProjectForTx(t),
        externalId,
        plaidId: t.plaidId,
        notes: t.notes,
      }, F.transactions);
      dbTxIdByExternalId.set(String(externalId), dbId);
      if (plaidCol && t.plaidId) dbTxIdByPlaidId.set(String(t.plaidId), dbId);
      if (t.id !== undefined && t.id !== null) dbTxIdByExportId.set(String(t.id), dbId);
      if (t.externalId) dbTxIdByExportId.set(String(t.externalId), dbId);
      if (t.plaidId) dbTxIdByExportId.set(String(t.plaidId), dbId);
      dbTxIdByTuple.set(tupleOf(accountDbId, t.date, t.amountCents, merchantKey), dbId);
      summary.transactions.inserted++;
    }

    // ------------------------------------------------------------------
    // 5. budgets — natural key (categoryKey, period)
    // ------------------------------------------------------------------
    if (T.budgets && budgetsExp.length) {
      const catCol = pickColumn(cols.budgets, F.budgets.categoryKey);
      const perCol = pickColumn(cols.budgets, F.budgets.period);
      if (!catCol || !perCol) {
        warn('budgets table lacks category/period columns; budgets skipped');
        summary.budgets.skipped += budgetsExp.length;
      } else {
        const existing = new Set(
          db.prepare(`SELECT "${catCol}" AS c, "${perCol}" AS p FROM "${T.budgets}"`).all()
            .map((r) => [r.c, r.p].join('|'))
        );
        for (const b of budgetsExp) {
          if (!b.categoryKey || !b.period) { warn('budget without categoryKey/period skipped'); summary.budgets.skipped++; continue; }
          if (!['monthly', 'annual'].includes(b.period)) { warn(`budget ${b.categoryKey} has unknown period "${b.period}"; skipped`); summary.budgets.skipped++; continue; }
          if (T.categories && !knownCategories.has(String(b.categoryKey))) { warn(`budget for unknown category "${b.categoryKey}"; skipped`); summary.budgets.skipped++; continue; }
          const key = [b.categoryKey, b.period].join('|');
          if (existing.has(key)) { summary.budgets.skipped++; continue; }
          insertRow(db, T.budgets, cols.budgets, {
            categoryKey: b.categoryKey, period: b.period, limitCents: b.limitCents,
          }, F.budgets);
          existing.add(key);
          summary.budgets.inserted++;
        }
      }
    } else if (!T.budgets && budgetsExp.length) {
      warn('budgets.json present but no budgets table found; skipped');
      summary.budgets.skipped += budgetsExp.length;
    }

    // ------------------------------------------------------------------
    // 6. merchant_rules — natural key merchantKey
    // ------------------------------------------------------------------
    if (T.merchant_rules && rulesExp.length) {
      const mkCol = pickColumn(cols.merchant_rules, F.merchant_rules.merchantKey);
      if (!mkCol) {
        warn('merchant_rules table lacks merchant key column; rules skipped');
        summary.merchant_rules.skipped += rulesExp.length;
      } else {
        const existing = new Set(
          db.prepare(`SELECT "${mkCol}" AS k FROM "${T.merchant_rules}"`).all().map((r) => String(r.k))
        );
        for (const r of rulesExp) {
          // store the normalized key: it is what the backend matches on
          const mk = normalizeMerchant(r.merchantKey || r.merchant || '');
          if (!mk || !r.categoryKey) { warn('merchant rule without merchant/category skipped'); summary.merchant_rules.skipped++; continue; }
          if (T.categories && !knownCategories.has(String(r.categoryKey))) { warn(`merchant rule for unknown category "${r.categoryKey}"; skipped`); summary.merchant_rules.skipped++; continue; }
          if (existing.has(mk)) { summary.merchant_rules.skipped++; continue; }
          insertRow(db, T.merchant_rules, cols.merchant_rules, { merchantKey: mk, categoryKey: r.categoryKey }, F.merchant_rules);
          existing.add(mk);
          summary.merchant_rules.inserted++;
        }
      }
    } else if (!T.merchant_rules && rulesExp.length) {
      warn('merchant_rules.json present but no merchant_rules table found; skipped');
      summary.merchant_rules.skipped += rulesExp.length;
    }

    // ------------------------------------------------------------------
    // 7. refund_links — resolve tx ids via export id / externalId / plaidId,
    //    then db external_id/plaid_id, then (account,date,amountCents,merchant) tuple
    // ------------------------------------------------------------------
    const resolveTxDbId = (ref) => {
      const s = String(ref);
      if (dbTxIdByExportId.has(s)) return dbTxIdByExportId.get(s);
      if (dbTxIdByExternalId.has(s)) return dbTxIdByExternalId.get(s);
      if (dbTxIdByPlaidId.has(s)) return dbTxIdByPlaidId.get(s);
      // tuple fallback: find the export tx with this id, then match its tuple in db
      const exp = txRows.find((t) =>
        String(t.id ?? '') === s || String(t.externalId ?? '') === s || String(t.plaidId ?? '') === s);
      if (exp) {
        const merchantKey = exp.merchantKey || normalizeMerchant(exp.merchant || '');
        const accountDbId = accountDbIdByRefKey.get(accountRefKeyOf(exp)) ?? null;
        const hit = dbTxIdByTuple.get(tupleOf(accountDbId, exp.date, exp.amountCents, merchantKey)) ??
          dbTxIdByTuple.get(tupleOf('', exp.date, exp.amountCents, merchantKey));
        if (hit) return hit;
      }
      return null;
    };

    if (T.refund_links && refundsExp.length) {
      const rCol = pickColumn(cols.refund_links, F.refund_links.refundTxId);
      const oCol = pickColumn(cols.refund_links, F.refund_links.originalTxId);
      if (!rCol || !oCol) {
        warn('refund_links table lacks refund/original id columns; links skipped');
        summary.refund_links.skipped += refundsExp.length;
      } else {
        const existing = new Set(
          db.prepare(`SELECT "${rCol}" AS r, "${oCol}" AS o FROM "${T.refund_links}"`).all()
            .map((x) => [x.r, x.o].join('|'))
        );
        for (const l of refundsExp) {
          const rId = resolveTxDbId(l.refundTxId);
          const oId = resolveTxDbId(l.originalTxId);
          if (rId === null || oId === null) {
            warn(`refund link unresolvable (refund=${l.refundTxId} original=${l.originalTxId}); skipped`);
            summary.refund_links.skipped++;
            continue;
          }
          if (existing.has([rId, oId].join('|'))) { summary.refund_links.skipped++; continue; }
          insertRow(db, T.refund_links, cols.refund_links, { refundTxId: rId, originalTxId: oId }, F.refund_links);
          existing.add([rId, oId].join('|'));
          summary.refund_links.inserted++;
        }
      }
    } else if (!T.refund_links && refundsExp.length) {
      warn('refund_links.json present but no refund_links table found; skipped');
      summary.refund_links.skipped += refundsExp.length;
    }
  });

  runAll();

  // --- summary ---
  console.log('\nImport summary:');
  for (const [entity, c] of Object.entries(summary)) {
    console.log(`  ${entity}: inserted=${c.inserted} skipped=${c.skipped}`);
  }
  if (warnings.length) console.log(`  warnings: ${warnings.length}`);
  if (typeof db.close === 'function') db.close();
  console.log('Done.');
}

main();
