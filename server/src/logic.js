// logic.js — business logic shared by the REST routes.
// Pure-ish helpers that take the db handle; no Express here (except HttpError).

import { normalizeMerchant } from './db.js';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg = 'not found') => new HttpError(404, msg);

// ---------------------------------------------------------------------------
// Date helpers (local server time, YYYY-MM-DD strings)
// ---------------------------------------------------------------------------

export function todayLocal(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowLocalDateTime(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function isValidDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00').getTime());
}

export function isValidMonth(s) {
  if (typeof s !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return false;
  return true;
}

// 'YYYY-MM' -> { start:'YYYY-MM-01', endExclusive:'<first day of next month>' }
export function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const start = `${month}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start, endExclusive: next };
}

export function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayLocal(d);
}

export function shiftMonth(month, delta) {
  let [y, m] = month.split('-').map(Number);
  m += delta;
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Spending math
// ---------------------------------------------------------------------------
//
// A transaction counts as "spending" with signed contribution:
//   expense -> +amount_cents, income -> -amount_cents
// (so refunds/credits offset the original charge when they are included).
//
// Exclusions, applied per context:
//   (a) refund-linked pairs — any tx whose id appears as refund_tx_id OR
//       original_tx_id in refund_links. Excluded from budgets, analytics,
//       projects and comparisons. (NOT excluded from credit-card Spending YTD,
//       where the pair nets out to ~0 anyway.)
//   (b) fund movements — category_key IN ('transfers', 'income'), excluded when
//       excludeFundMovements=true (default true). Income and transfers are
//       cash movements / earnings, not consumption, so they do not count in budgets.
//   (c) reimbursable txs — excluded from BUDGET spent (never from analysis
//       unless asked via includeReimbursable=false).
//   (d) pending — excluded (a pending authorization is not finalized spend).

export function spendingSumExpr(alias = 't') {
  return `COALESCE(SUM(CASE WHEN ${alias}.kind = 'expense' THEN ${alias}.amount_cents ELSE -${alias}.amount_cents END), 0)`;
}

// Effective budget category for a transaction: if it belongs to a project with
// a target budget_category_key set, the whole project counts toward that target
// category while the transaction retains its own t.category_key.
export function effectiveCategoryExpr(txAlias = 't', projAlias = 'p') {
  return `COALESCE(NULLIF(${projAlias}.budget_category_key, ''), ${txAlias}.category_key)`;
}

export function spendingWhere({
  alias = 't',
  excludeFundMovements = true,
  excludeReimbursable = false,
  excludePending = true,
  excludeRefunded = true,
  excludeDisabled = true,
} = {}) {
  const clauses = [];
  if (excludeDisabled) {
    clauses.push(`${alias}.account_id NOT IN (SELECT id FROM accounts WHERE disabled = 1)`);
  }
  if (excludeFundMovements) clauses.push(`${alias}.category_key NOT IN ('transfers', 'income')`);
  if (excludeReimbursable) clauses.push(`${alias}.reimbursable = 0`);
  if (excludePending) clauses.push(`${alias}.pending = 0`);
  if (excludeRefunded) {
    clauses.push(
      `${alias}.id NOT IN (SELECT refund_tx_id FROM refund_links UNION SELECT original_tx_id FROM refund_links)`
    );
  }
  return clauses.length ? clauses.join(' AND ') : '1=1';
}

// Net spending (signed) for one category in one month, budget rules.
export function spentForCategoryMonth(db, categoryKey, month) {
  const { start, endExclusive } = monthRange(month);
  const row = db
    .prepare(
      `SELECT ${spendingSumExpr('t')} AS total FROM transactions t
       LEFT JOIN projects p ON p.id = t.project_id
       WHERE ${effectiveCategoryExpr('t', 'p')} = ? AND t.date >= ? AND t.date < ?
         AND ${spendingWhere({ alias: 't', excludeFundMovements: true, excludeReimbursable: true, excludePending: true, excludeRefunded: true })}`
    )
    .get(categoryKey, start, endExclusive);
  return row.total;
}

// ---------------------------------------------------------------------------
// Categories / merchant rules
// ---------------------------------------------------------------------------

export function categoryExists(db, key) {
  return !!db.prepare('SELECT 1 FROM categories WHERE key = ?').get(key);
}

export function lookupMerchantRule(db, merchantKey) {
  const row = db.prepare('SELECT category_key FROM merchant_rules WHERE merchant_key = ?').get(merchantKey);
  return row ? row.category_key : null;
}

// Plaid personal_finance_category -> our category key. detailed first
// (it distinguishes e.g. GROCERIES vs RESTAURANTS), then primary.
const PLAID_PRIMARY_MAP = {
  INCOME: 'income',
  FOOD_AND_DRINK: 'dining',
  TRANSPORTATION: 'transport',
  TRAVEL: 'travel',
  ENTERTAINMENT: 'entertainment',
  GENERAL_MERCHANDISE: 'shopping',
  GENERAL_SERVICES: 'bills',
  HOME_IMPROVEMENT: 'housing',
  MEDICAL: 'health',
  PERSONAL_CARE: 'health',
  RENT_AND_UTILITIES: 'utilities',
  BANK_FEES: 'bills',
  TRANSFER_IN: 'transfers',
  TRANSFER_OUT: 'transfers',
  GOVERNMENT_AND_NON_PROFIT: 'bills',
};

export function mapPlaidCategory(primary, detailed) {
  const d = String(detailed || '').toUpperCase();
  if (d.includes('GROCER')) return 'groceries';
  if (d.includes('RESTAURANT') || d.includes('COFFEE') || d.includes('FAST_FOOD')) return 'dining';
  if (d.includes('RENT')) return 'housing';
  if (d.includes('UTILITIES') || d.includes('CABLE') || d.includes('INTERNET') || d.includes('TELEPHONE')) return 'utilities';
  if (d.includes('GAS') || d.includes('PARKING') || d.includes('TOLLS') || d.includes('PUBLIC_TRANSPORTATION')) return 'transport';
  if (d.includes('AIRLINES') || d.includes('HOTELS') || d.includes('LODGING')) return 'travel';
  if (d.includes('INCOME') || d.includes('PAYROLL') || d.includes('SALARY') || d.includes('DIVIDEND') || d.includes('INTEREST')) return 'income';
  const mapped = PLAID_PRIMARY_MAP[String(primary || '').toUpperCase()];
  return mapped || 'other';
}

// Resolve the category for a new transaction:
//   explicit categoryKey (if valid) -> merchant rule -> Plaid-mapped base -> 'other'.
export function resolveCategory(db, { categoryKey, merchantKey, plaidPrimary, plaidDetailed }) {
  if (categoryKey && categoryExists(db, categoryKey)) return categoryKey;
  let cat = mapPlaidCategory(plaidPrimary, plaidDetailed);
  if (merchantKey && merchantKey.includes('DIRECT DEPOSIT')) cat = 'transfers';
  const rule = merchantKey ? lookupMerchantRule(db, merchantKey) : null;
  if (rule) cat = rule;
  return cat;
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

const INSERT_TX_SQL = `
INSERT OR IGNORE INTO transactions
  (account_id, date, merchant, merchant_key, amount_cents, kind, category_key,
   reimbursable, pending, project_id, external_id, plaid_id, notes)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

export function insertTransaction(db, tx) {
  // tx: {accountId,date,merchant,amountCents,kind,categoryKey?,reimbursable?,
  //      pending?,projectId?,externalId?,plaidId?,notes?,plaidPrimary?,plaidDetailed?}
  const account = db.prepare('SELECT id FROM accounts WHERE id = ?').get(tx.accountId);
  if (!account) throw badRequest('unknown accountId');
  if (!isValidDate(tx.date)) throw badRequest('date must be YYYY-MM-DD');
  if (!Number.isInteger(tx.amountCents) || tx.amountCents < 0) throw badRequest('amountCents must be a non-negative integer');
  if (tx.kind !== 'expense' && tx.kind !== 'income') throw badRequest("kind must be 'expense' or 'income'");

  const merchant = String(tx.merchant ?? '').trim().replace(/\s+/g, ' ');
  const merchantKey = normalizeMerchant(merchant);
  const categoryKey = resolveCategory(db, {
    categoryKey: tx.categoryKey,
    merchantKey,
    plaidPrimary: tx.plaidPrimary,
    plaidDetailed: tx.plaidDetailed,
  });
  if (tx.projectId !== undefined && tx.projectId !== null) {
    const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(tx.projectId);
    if (!p) throw badRequest('unknown projectId');
  }
  const res = db
    .prepare(INSERT_TX_SQL)
    .run(
      tx.accountId, tx.date, merchant, merchantKey, tx.amountCents, tx.kind, categoryKey,
      tx.reimbursable ? 1 : 0, tx.pending ? 1 : 0,
      tx.projectId ?? null, tx.externalId ?? null, tx.plaidId ?? null, tx.notes ?? ''
    );
  return { inserted: res.changes === 1, id: res.changes === 1 ? Number(res.lastInsertRowid) : null };
}

// Full listing row shape for GET /api/transactions and refund candidates.
const TX_LIST_SELECT = `
  t.id, t.account_id AS accountId, a.name AS accountName, a.institution AS institution,
  a.last_four AS lastFour, t.date, t.merchant, t.merchant_key AS merchantKey,
  t.amount_cents AS amountCents, t.kind, t.category_key AS categoryKey,
  t.reimbursable, t.pending, t.project_id AS projectId, p.name AS projectName,
  p.emoji AS projectEmoji, p.budget_category_key AS projectCategoryKey,
  t.plaid_id AS plaidId, t.external_id AS externalId, t.notes,
  rl.id AS _linkId, rl.refund_tx_id AS _refundTxId, rl.original_tx_id AS _originalTxId
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN projects p ON p.id = t.project_id
  LEFT JOIN refund_links rl ON rl.refund_tx_id = t.id OR rl.original_tx_id = t.id`;

function shapeTxRow(r) {
  const isRefund = r._refundTxId === r.id;
  return {
    id: r.id,
    accountId: r.accountId,
    accountName: r.accountName,
    institution: r.institution,
    lastFour: r.lastFour,
    date: r.date,
    merchant: r.merchant,
    merchantKey: r.merchantKey,
    amountCents: r.amountCents,
    kind: r.kind,
    categoryKey: r.categoryKey,
    reimbursable: r.reimbursable,
    pending: r.pending,
    projectId: r.projectId,
    projectName: r.projectName,
    projectEmoji: r.projectEmoji || '',
    projectCategoryKey: r.projectCategoryKey || null,
    plaidId: r.plaidId,
    externalId: r.externalId,
    notes: r.notes,
    // On the refund side: link id + the original tx it refunds.
    // On the original side: same link id, refundOfId null, linkedTxId = refundTxId.
    refundLinkId: r._linkId ?? null,
    refundOfId: isRefund ? r._originalTxId : null,
    linkedTxId: isRefund ? r._originalTxId : (r._linkId ? r._refundTxId : null),
  };
}

export function getTxById(db, id) {
  const row = db.prepare(`SELECT ${TX_LIST_SELECT} WHERE t.id = ?`).get(id);
  return row ? shapeTxRow(row) : null;
}

export function listTransactions(db, filters = {}) {
  const where = [];
  const params = [];
  const effCat = effectiveCategoryExpr('t', 'p');
  if (filters.start) {
    if (!isValidDate(filters.start)) throw badRequest('start must be YYYY-MM-DD');
    where.push('t.date >= ?'); params.push(filters.start);
  }
  if (filters.end) {
    if (!isValidDate(filters.end)) throw badRequest('end must be YYYY-MM-DD');
    where.push('t.date <= ?'); params.push(filters.end);
  }
  if (filters.accountId !== undefined) {
    where.push('t.account_id = ?'); params.push(filters.accountId);
  } else if (!filters.includeDisabled) {
    where.push('a.disabled = 0');
  }
  if (filters.projectId !== undefined) { where.push('t.project_id = ?'); params.push(filters.projectId); }
  if (filters.institution) { where.push('a.institution = ?'); params.push(filters.institution); }
  if (filters.categoryKey) { where.push(`${effCat} = ?`); params.push(filters.categoryKey); }
  if (filters.unbudgeted) {
    where.push(`${effCat} NOT IN (SELECT DISTINCT category_key FROM budgets)`);
    where.push(`${effCat} NOT IN ('transfers', 'income')`);
  }
  if (filters.merchantKey) { where.push('t.merchant_key = ?'); params.push(filters.merchantKey); }
  if (filters.merchantLike) { where.push('instr(t.merchant, ?) > 0'); params.push(filters.merchantLike); }
  if (filters.reimbursable !== undefined) { where.push('t.reimbursable = ?'); params.push(filters.reimbursable ? 1 : 0); }
  if (filters.pending !== undefined) { where.push('t.pending = ?'); params.push(filters.pending ? 1 : 0); }
  if (filters.excludeFundMovements) { where.push("t.category_key NOT IN ('transfers', 'income')"); }
  if (filters.hideRefunded) {
    where.push('t.id NOT IN (SELECT refund_tx_id FROM refund_links UNION SELECT original_tx_id FROM refund_links)');
  }
  const limit = Math.min(Math.max(parseInt(filters.limit ?? '500', 10) || 500, 1), 5000);
  const sql = `SELECT ${TX_LIST_SELECT}${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY t.date DESC, t.id DESC LIMIT ${limit}`;
  return db.prepare(sql).all(...params).map(shapeTxRow);
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------
//
// GET /api/budgets?month=YYYY-MM
//   monthly row: spent = spending in that month (reimbursable excluded,
//     refund-pairs excluded, transfers excluded).
//   incomingRollover[M] = SUM over m=1..M-1 of (limitCents - spentInMonth(m))
//     within the same year; January -> 0. available = limit + incoming.
//     (Rollover is cumulative and can go negative after overspend; it resets
//     every January and never carries across years.)
//   annual row: spent = Jan 1 -> end of viewed month (or today when the viewed
//     month is the current month). No monthly rollover applies to annual rows.
//   unbudgetedYtdCents: categories with NO budget row, spent Jan 1 -> today
//     ALWAYS (ignores the viewed month), same budget exclusions.
//   totalIncomingRolloverCents = sum of incomingRolloverCents across rows.

export function getBudgets(db, month) {
  if (!isValidMonth(month)) throw badRequest('month must be YYYY-MM');
  const [year, mon] = month.split('-').map(Number);
  const yearStr = String(year);
  const effCat = effectiveCategoryExpr('t', 'p');

  const budgets = db
    .prepare(
      `SELECT b.id, b.category_key, b.period, b.limit_cents, c.label, c.emoji
       FROM budgets b JOIN categories c ON c.key = b.category_key
       ORDER BY c.label`
    )
    .all();

  const rows = budgets.map((b) => {
    let spentCents;
    let monthSpentCents = 0;
    let incomingRolloverCents = 0;
    if (b.period === 'monthly') {
      spentCents = spentForCategoryMonth(db, b.category_key, month);
      monthSpentCents = spentCents;
      if (mon > 1) {
        // One grouped query for Jan..viewed-month, then fill missing months with 0.
        const monthly = db
          .prepare(
            `SELECT substr(t.date, 1, 7) AS ym, ${spendingSumExpr('t')} AS total
             FROM transactions t
             LEFT JOIN projects p ON p.id = t.project_id
             WHERE ${effCat} = ? AND t.date >= ? AND t.date < ?
               AND ${spendingWhere({ alias: 't', excludeFundMovements: true, excludeReimbursable: true, excludePending: true, excludeRefunded: true })}
             GROUP BY ym`
          )
          .all(b.category_key, `${yearStr}-01-01`, monthRange(month).start);
        const byMonth = new Map(monthly.map((r) => [r.ym, r.total]));
        for (let m = 1; m < mon; m++) {
          const ym = `${yearStr}-${String(m).padStart(2, '0')}`;
          const spent = byMonth.get(ym) ?? 0;
          incomingRolloverCents += b.limit_cents - spent;
        }
      }
    } else {
      monthSpentCents = spentForCategoryMonth(db, b.category_key, month);
      // Annual: Jan 1 -> end of viewed month, or today if viewed month is current.
      const today = todayLocal();
      const { endExclusive } = monthRange(month);
      const end = endExclusive <= today ? addDays(endExclusive, -1) : today;
      const row = db
        .prepare(
          `SELECT ${spendingSumExpr('t')} AS total FROM transactions t
           LEFT JOIN projects p ON p.id = t.project_id
           WHERE ${effCat} = ? AND t.date >= ? AND t.date <= ?
             AND ${spendingWhere({ alias: 't', excludeFundMovements: true, excludeReimbursable: true, excludePending: true, excludeRefunded: true })}`
        )
        .get(b.category_key, `${yearStr}-01-01`, end);
      spentCents = row.total;
    }
    return {
      budgetId: b.id,
      categoryKey: b.category_key,
      label: b.label,
      emoji: b.emoji,
      period: b.period,
      limitCents: b.limit_cents,
      spentCents,
      monthSpentCents,
      incomingRolloverCents,
      availableCents: b.limit_cents + incomingRolloverCents,
    };
  });

  // End of viewed month (or today when viewing the current month).
  const today = todayLocal();
  const { endExclusive } = monthRange(month);
  const periodEnd = endExclusive <= today ? addDays(endExclusive, -1) : today;

  // Unbudgeted: categories with no budget row at all, Jan 1 -> end of viewed month.
  const budgetKeys = new Set(budgets.map((b) => b.category_key));
  const perCat = db
    .prepare(
      `SELECT ${effCat} AS categoryKey, ${spendingSumExpr('t')} AS total
       FROM transactions t
       LEFT JOIN projects p ON p.id = t.project_id
       WHERE t.date >= ? AND t.date <= ?
         AND ${spendingWhere({ alias: 't', excludeFundMovements: true, excludeReimbursable: true, excludePending: true, excludeRefunded: true })}
       GROUP BY ${effCat}`
    )
    .all(`${yearStr}-01-01`, periodEnd);
  let unbudgetedYtdCents = 0;
  let ytdBudgetSpentCents = 0;
  for (const r of perCat) {
    if (budgetKeys.has(r.categoryKey)) {
      ytdBudgetSpentCents += r.total;
    } else if (r.categoryKey !== 'transfers' && r.categoryKey !== 'income' && r.total !== 0) {
      unbudgetedYtdCents += r.total;
    }
  }

  // Income rows for viewed month:
  const { start: monthStart, endExclusive: monthEnd } = monthRange(month);
  const incomeCategoryRows = db
    .prepare(
      `SELECT ${effCat} AS categoryKey,
              COALESCE(c.label, 'Income') AS label,
              COALESCE(c.emoji, '💰') AS emoji,
              COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount_cents ELSE -t.amount_cents END), 0) AS totalCents,
              COUNT(*) AS count,
              GROUP_CONCAT(DISTINCT t.merchant) AS merchants
       FROM transactions t
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN categories c ON c.key = ${effCat}
       WHERE t.date >= ? AND t.date < ?
         AND t.account_id NOT IN (SELECT id FROM accounts WHERE disabled = 1)
         AND t.pending = 0
         AND t.id NOT IN (SELECT refund_tx_id FROM refund_links UNION SELECT original_tx_id FROM refund_links)
         AND (${effCat} = 'income' OR (c.builtin = 0 AND c.key LIKE '%income%'))
       GROUP BY ${effCat}
       ORDER BY totalCents DESC`
    )
    .all(monthStart, monthEnd);

  let incomeRows = incomeCategoryRows.filter((r) => r.totalCents > 0);
  if (incomeRows.length === 0) {
    const incCat = db.prepare("SELECT * FROM categories WHERE key = 'income'").get() || { key: 'income', label: 'Income', emoji: '💰' };
    incomeRows = [{
      categoryKey: incCat.key,
      label: incCat.label,
      emoji: incCat.emoji || '💰',
      totalCents: 0,
      count: 0,
      merchants: '',
    }];
  }

  const totalIncomeCents = incomeRows.reduce((sum, r) => sum + r.totalCents, 0);

  const totalIncomingRolloverCents = rows.reduce((s, r) => s + r.incomingRolloverCents, 0);
  return {
    month,
    rows,
    ytdBudgetSpentCents,
    unbudgetedYtdCents,
    totalIncomingRolloverCents,
    income: {
      totalCents: totalIncomeCents,
      rows: incomeRows,
    },
  };
}

// GET /api/budgets/history — historical spending by month for a given budget or unbudgeted
export function getBudgetHistory(db, { categoryKey, isUnbudgeted, isIncome, endMonth, count, excludeReimbursable = true, excludeFundMovements = true }) {
  if (!isValidMonth(endMonth)) throw badRequest('endMonth must be YYYY-MM');
  const n = Math.min(Math.max(parseInt(count, 10) || 6, 1), 36);
  const startMonth = shiftMonth(endMonth, -(n - 1));
  const { endExclusive } = monthRange(endMonth);
  const startDate = `${startMonth}-01`;
  const endDate = endExclusive;

  const effCat = effectiveCategoryExpr('t', 'p');

  if (isIncome || categoryKey === 'income') {
    const whereClauses = [
      't.date >= ?',
      't.date < ?',
      't.account_id NOT IN (SELECT id FROM accounts WHERE disabled = 1)',
      't.pending = 0',
      't.id NOT IN (SELECT refund_tx_id FROM refund_links UNION SELECT original_tx_id FROM refund_links)',
      categoryKey ? `${effCat} = ?` : `(${effCat} = 'income' OR (c.builtin = 0 AND c.key LIKE '%income%'))`,
    ];
    const params = [startDate, endDate];
    if (categoryKey) params.push(categoryKey);

    const sql = `
      SELECT substr(t.date, 1, 7) AS ym,
             COALESCE(SUM(CASE WHEN t.kind = 'income' THEN t.amount_cents ELSE -t.amount_cents END), 0) AS total
      FROM transactions t
      LEFT JOIN projects p ON p.id = t.project_id
      LEFT JOIN categories c ON c.key = ${effCat}
      WHERE ${whereClauses.join(' AND ')}
      GROUP BY ym
    `;
    const rows = db.prepare(sql).all(...params);
    const byMonth = new Map(rows.map((r) => [r.ym, r.total]));

    const history = [];
    for (let i = 0; i < n; i++) {
      const ym = shiftMonth(startMonth, i);
      const spentCents = Math.max(0, byMonth.get(ym) ?? 0);
      history.push({
        month: ym,
        spentCents,
        limitCents: 0,
        period: 'monthly',
      });
    }

    return {
      categoryKey: categoryKey || 'income',
      isUnbudgeted: false,
      isIncome: true,
      limitCents: 0,
      period: 'monthly',
      history,
    };
  }
  const whereClauses = [
    't.date >= ?',
    't.date < ?',
    spendingWhere({
      alias: 't',
      excludeFundMovements: !!excludeFundMovements,
      excludeReimbursable: !!excludeReimbursable,
      excludePending: true,
      excludeRefunded: true,
    }),
  ];
  const params = [startDate, endDate];

  if (isUnbudgeted) {
    whereClauses.push(`${effCat} NOT IN (SELECT category_key FROM budgets)`);
    whereClauses.push(`${effCat} NOT IN ('transfers', 'income')`);
  } else if (categoryKey) {
    whereClauses.push(`${effCat} = ?`);
    params.push(categoryKey);
  }

  const sql = `
    SELECT substr(t.date, 1, 7) AS ym,
           ${spendingSumExpr('t')} AS total
    FROM transactions t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE ${whereClauses.join(' AND ')}
    GROUP BY ym
  `;
  const rows = db.prepare(sql).all(...params);
  const byMonth = new Map(rows.map((r) => [r.ym, r.total]));

  let overallLimitCents = 0;
  let overallPeriod = null;
  if (!isUnbudgeted && categoryKey) {
    const budgetRow = db.prepare('SELECT * FROM budgets WHERE category_key = ?').get(categoryKey);
    if (budgetRow) {
      overallLimitCents = budgetRow.limit_cents;
      overallPeriod = budgetRow.period;
    }
  } else if (!isUnbudgeted && !categoryKey) {
    // Total monthly benchmark across all categories (monthly budgets + annual budgets / 12)
    const monthlySum = db.prepare("SELECT COALESCE(SUM(limit_cents), 0) AS total FROM budgets WHERE period = 'monthly'").get().total;
    const annualSum = db.prepare("SELECT COALESCE(SUM(limit_cents), 0) AS total FROM budgets WHERE period = 'annual'").get().total;
    overallLimitCents = monthlySum + Math.round(annualSum / 12);
    overallPeriod = overallLimitCents > 0 ? 'monthly' : null;
  }

  const history = [];
  for (let i = 0; i < n; i++) {
    const ym = shiftMonth(startMonth, i);
    const spentCents = byMonth.get(ym) ?? 0;
    history.push({
      month: ym,
      spentCents,
      limitCents: overallLimitCents,
      period: overallPeriod,
    });
  }

  return {
    categoryKey: categoryKey || null,
    isUnbudgeted: !!isUnbudgeted,
    limitCents: overallLimitCents,
    period: overallPeriod,
    history,
  };
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

// Credit-card Spending YTD (account detail): Jan 1 -> today, ALL non-pending
// txs on that account. Refund-linked pairs are INCLUDED here (they net out:
// charge adds, credit subtracts). 'transfers' & 'income' excluded.
// Returns null for non-credit accounts.
export function accountSpendingYtdCents(db, account) {
  if (account.kind !== 'credit' || account.disabled) return null;
  const today = todayLocal();
  const row = db
    .prepare(
      `SELECT ${spendingSumExpr('t')} AS total FROM transactions t
       WHERE t.account_id = ? AND t.date >= ? AND t.date <= ?
         AND t.pending = 0 AND t.category_key NOT IN ('transfers', 'income')`
    )
    .get(account.id, `${today.slice(0, 4)}-01-01`, today);
  return row.total;
}

function normInstName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findPlaidItemForAccount(db, account) {
  if (account.is_manual) return null;
  const link = db
    .prepare('SELECT plaid_item_id FROM plaid_account_links WHERE local_account_id = ?')
    .get(account.id);
  if (link) {
    const item = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(link.plaid_item_id);
    if (item) return item;
  }
  const na = normInstName(account.institution);
  if (!na) return null;
  const items = db.prepare('SELECT * FROM plaid_items ORDER BY id DESC').all();
  return (
    items.find((it) => {
      const nb = normInstName(it.institution_name);
      return nb && (na === nb || na.startsWith(nb) || nb.startsWith(na));
    }) || null
  );
}

export function accountPayload(db, account) {
  // stale: non-manual account whose last sync is older than 24h (or never synced).
  let stale = false;
  let plaidLinked = false;
  let syncError = null;
  if (!account.is_manual) {
    if (!account.last_sync_at) stale = true;
    else {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const cutoffStr = `${todayLocal(cutoff)} ${String(cutoff.getHours()).padStart(2, '0')}:${String(cutoff.getMinutes()).padStart(2, '0')}:${String(cutoff.getSeconds()).padStart(2, '0')}`;
      stale = account.last_sync_at < cutoffStr;
    }
    const item = findPlaidItemForAccount(db, account);
    plaidLinked = !!item;
    syncError = item?.last_error || null;
  }
  return {
    id: account.id,
    name: account.name,
    institution: account.institution,
    lastFour: account.last_four,
    kind: account.kind,
    isManual: !!account.is_manual,
    balanceCents: account.balance_cents,
    limitCents: account.limit_cents,
    lastSyncAt: account.last_sync_at,
    archived: !!account.archived,
    disabled: !!account.disabled,
    stale,
    plaidLinked,
    syncError,
    spendingYtdCents: account.disabled ? 0 : accountSpendingYtdCents(db, account),
  };
}

export function listAccounts(db, { includeArchived = false } = {}) {
  const rows = db
    .prepare(
      `SELECT * FROM accounts${includeArchived ? '' : ' WHERE archived = 0'}
       ORDER BY CASE WHEN institution IS NULL OR institution = '' THEN 1 ELSE 0 END,
                institution COLLATE NOCASE ASC,
                name COLLATE NOCASE ASC`
    )
    .all();
  return rows.map((a) => accountPayload(db, a));
}

// ---------------------------------------------------------------------------
// Refund links
// ---------------------------------------------------------------------------

function linkedTxIds(db) {
  const rows = db.prepare('SELECT refund_tx_id AS id FROM refund_links UNION SELECT original_tx_id AS id FROM refund_links').all();
  return new Set(rows.map((r) => r.id));
}

// Refund candidates for an inflow tx R: expense txs with date in
// [R.date - 90 days, R.date + 15 days], |amount - R.amount| <= 3% of R.amount,
// not already linked, sorted by |amount diff| ascending.
// Integer-safe 3% test: diff * 100 <= amount * 3.
export function refundCandidates(db, refundTxId) {
  const r = db.prepare('SELECT id, date, amount_cents, kind FROM transactions WHERE id = ?').get(refundTxId);
  if (!r) throw notFound('transaction not found');
  if (r.kind !== 'income') throw badRequest('refund candidates require an inflow (income) transaction');
  const from = addDays(r.date, -90);
  const to = addDays(r.date, 15);
  const rows = db
    .prepare(
      `SELECT ${TX_LIST_SELECT}
       WHERE t.kind = 'expense' AND t.id != ? AND t.date >= ? AND t.date <= ?
         AND ABS(t.amount_cents - ?) * 100 <= ? * 3
         AND t.id NOT IN (SELECT refund_tx_id FROM refund_links UNION SELECT original_tx_id FROM refund_links)
       ORDER BY ABS(t.amount_cents - ?) ASC, t.date DESC`
    )
    .all(r.id, from, to, r.amount_cents, r.amount_cents, r.amount_cents);
  return rows.map((row) => ({ ...shapeTxRow(row), amountDiffCents: Math.abs(row.amountCents - r.amount_cents) }));
}

export function listRefundLinks(db) {
  const rows = db
    .prepare('SELECT id, refund_tx_id AS refundTxId, original_tx_id AS originalTxId FROM refund_links ORDER BY id DESC')
    .all();
  const out = rows
    .map((r) => {
      const refundTx = getTxById(db, r.refundTxId);
      const originalTx = getTxById(db, r.originalTxId);
      if (!refundTx || !originalTx) return null;
      return {
        id: r.id,
        refundTxId: r.refundTxId,
        originalTxId: r.originalTxId,
        refundTx,
        originalTx,
      };
    })
    .filter(Boolean);
  out.sort((a, b) => (b.refundTx.date || '').localeCompare(a.refundTx.date || ''));
  return out;
}

export function createRefundLink(db, refundTxId, originalTxId) {
  if (!Number.isInteger(refundTxId) || !Number.isInteger(originalTxId)) throw badRequest('refundTxId and originalTxId must be integers');
  if (refundTxId === originalTxId) throw badRequest('cannot link a transaction to itself');
  const refund = db.prepare('SELECT id, kind FROM transactions WHERE id = ?').get(refundTxId);
  const original = db.prepare('SELECT id, kind FROM transactions WHERE id = ?').get(originalTxId);
  if (!refund || !original) throw notFound('transaction not found');
  if (refund.kind !== 'income') throw badRequest('refundTxId must be an inflow (income) transaction');
  if (original.kind !== 'expense') throw badRequest('originalTxId must be an expense transaction');
  const linked = linkedTxIds(db);
  if (linked.has(refundTxId) || linked.has(originalTxId)) throw badRequest('one of these transactions is already linked');
  const res = db.prepare('INSERT INTO refund_links (refund_tx_id, original_tx_id) VALUES (?, ?)').run(refundTxId, originalTxId);
  return { id: Number(res.lastInsertRowid), refundTxId, originalTxId };
}

export function updateRefundLink(db, id, originalTxId) {
  if (!Number.isInteger(originalTxId)) throw badRequest('originalTxId must be an integer');
  const existing = db.prepare('SELECT * FROM refund_links WHERE id = ?').get(id);
  if (!existing) throw notFound('refund link not found');
  if (existing.refund_tx_id === originalTxId) throw badRequest('cannot link a transaction to itself');
  const original = db.prepare('SELECT id, kind FROM transactions WHERE id = ?').get(originalTxId);
  if (!original) throw notFound('original transaction not found');
  if (original.kind !== 'expense') throw badRequest('originalTxId must be an expense transaction');
  const conflict = db
    .prepare('SELECT id FROM refund_links WHERE id != ? AND (refund_tx_id = ? OR original_tx_id = ?)')
    .get(id, originalTxId, originalTxId);
  if (conflict) throw badRequest('that transaction is already linked to another refund');
  db.prepare('UPDATE refund_links SET original_tx_id = ? WHERE id = ?').run(originalTxId, id);
  return { id, refundTxId: existing.refund_tx_id, originalTxId };
}

export function deleteRefundLink(db, id) {
  const res = db.prepare('DELETE FROM refund_links WHERE id = ?').run(id);
  if (res.changes === 0) throw notFound('refund link not found');
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Statement CSV import
// ---------------------------------------------------------------------------

// Minimal CSV parser: handles quoted fields (with embedded commas/quotes and
// newlines), CRLF, and bare fields. Returns array of rows (arrays of strings).
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { rows.push(row); row = []; };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; }
        else { inQuotes = false; i++; }
      } else { field += ch; i++; }
    } else if (ch === '"') { inQuotes = true; i++; }
    else if (ch === ',') { pushField(); i++; }
    else if (ch === '\r') { i += text[i + 1] === '\n' ? 2 : 1; pushField(); pushRow(); }
    else if (ch === '\n') { i++; pushField(); pushRow(); }
    else { field += ch; i++; }
  }
  pushField();
  if (row.length > 1 || row[0] !== '') pushRow();
  return rows;
}

// Parse "$1,234.56", "(12.34)" (parentheses = negative), "-12.34" -> cents.
// Returns null when unparseable.
export function parseAmountCents(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) { negative = true; s = s.slice(1, -1); }
  s = s.replace(/\$/g, '').replace(/,/g, '').trim();
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  else if (s.startsWith('+')) s = s.slice(1);
  if (!/^\d+(\.\d{1,2})?$/.test(s.trim())) return null;
  const cents = Math.round(parseFloat(s) * 100);
  return negative ? -cents : cents;
}

// Accept YYYY-MM-DD, YYYY/MM/DD, MM/DD/YYYY, MM-DD-YYYY -> 'YYYY-MM-DD', else null.
export function parseCsvDate(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  let m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s);
  if (m) {
    const d = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return isValidDate(d) ? d : null;
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) {
    const d = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    return isValidDate(d) ? d : null;
  }
  return null;
}

export function mapCategoryDescription(desc) {
  if (!desc || typeof desc !== 'string') return null;
  const d = desc.toLowerCase();
  if (/grocery|supermarket|bakery|wholesale club|food store/.test(d)) return 'groceries';
  if (/restaurant|eating places|fast food|bar|tavern|drinking|caterer/.test(d)) return 'dining';
  if (/airline|hotel|motel|marriott|hyatt|travel|tourist|lodging/.test(d)) return 'travel';
  if (/fuel|service station|parking|limousine|taxicab|transportation|commuter|transit/.test(d)) return 'transport';
  if (/clothing|apparel|electronic|department|sporting goods|cosmetic|retail|merchandise|accessory|shoe|jewelry|book|hobby|toy/.test(d)) return 'shopping';
  if (/utility|utilities|electric|gas|water|sanitary|telecom|phone|cable|internet/.test(d)) return 'utilities';
  if (/insurance/.test(d)) return 'insurance';
  if (/pet|animal|veterinar/.test(d)) return 'pets';
  if (/drug store|pharmac|doctor|dentist|optometr|health|medical|chiropract|hospital/.test(d)) return 'health';
  if (/gift|novelty|souvenir|florist/.test(d)) return 'gifts';
  if (/entertainment|theatre|movie|recreation|golf|amusement|billiards|bowling/.test(d)) return 'entertainment';
  if (/school|college|university|education/.test(d)) return 'education';
  return null;
}

// Statement CSV import.
// - Columns detected case-insensitively from the header row:
//     date     <- /^date$/ or /transaction.*date/ or /posted.*date/
//     merchant <- /merchant.*name/ or /merchant/ (not category) or /description/ (not category)
//     category <- /category.*desc|merchant.*category/ (used as fallback category)
//     ref      <- /reference|^ref$/
//     amount   <- /amount/
// - Positive amount -> kind='expense'; negative -> kind='income' with |amount|.
// - Merchant containing "PAYMENT THANK YOU" or "CashBack" -> kind='income',
//   category 'transfers' (then merchant_rules may still override the category).
// - external_id = `csv-{lastFour}:{ref}:{amountCents}`, or when ref is empty:
//   `csv-{lastFour}:noref:{date}:{amountCents}:{merchant}`.
// - INSERT OR IGNORE -> {imported, skipped}.
export function importStatementCsv(db, { accountId, csvText, statementEndDate }) {
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
  if (!account) throw notFound('account not found');

  const rows = parseCsv(csvText ?? '');
  if (rows.length < 2) return { imported: 0, skipped: 0 };
  const header = rows[0].map((h) => String(h).trim().toLowerCase());
  const findCol = (patterns) => {
    for (const p of patterns) {
      const idx = header.findIndex((h) => p.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  };
  const dateCol = findCol([/^date$/, /transaction.*date/, /posted.*date/, /post/]);

  let merchantCol = header.findIndex((h) => /merchant.*name/.test(h) || (/merchant/.test(h) && !/category/.test(h)));
  if (merchantCol < 0) {
    merchantCol = header.findIndex((h) => (/description/.test(h) && !/category/.test(h)) || /detail/.test(h));
  }
  if (merchantCol < 0) {
    merchantCol = findCol([/merchant/, /description/, /detail/]);
  }

  const categoryDescCol = header.findIndex((h) => /category.*desc|merchant.*category|^category$/.test(h));
  const refCol = findCol([/reference/, /^ref$/]);
  const amountCol = findCol([/amount/]);
  if (dateCol < 0 || (merchantCol < 0 && categoryDescCol < 0) || amountCol < 0) {
    throw badRequest('could not detect date/merchant/amount columns in CSV header');
  }

  const lastFour = account.last_four || '0000';
  let imported = 0;
  let skipped = 0;
  const addedIds = [];
  const doImport = db.transaction((dataRows) => {
    for (const r of dataRows) {
      const date = parseCsvDate(r[dateCol]);
      let merchantRaw = (merchantCol >= 0 ? String(r[merchantCol] ?? '') : '').trim();
      const catDescRaw = (categoryDescCol >= 0 ? String(r[categoryDescCol] ?? '') : '').trim();

      if (!merchantRaw && catDescRaw) {
        merchantRaw = catDescRaw;
      }

      const signed = parseAmountCents(r[amountCol]);
      if (!date || !merchantRaw || signed === null || signed === 0) { skipped++; continue; }

      const kind = signed > 0 ? 'expense' : 'income';
      const amountCents = Math.abs(signed);
      const merchant = merchantRaw.replace(/\s+/g, ' ');
      const merchantKey = normalizeMerchant(merchant);

      let txKind = kind;
      let baseCategory = null;
      const upperMerchant = merchant.toUpperCase();
      if (upperMerchant.includes('PAYMENT THANK YOU') || upperMerchant.includes('PAYMENT - THANK YOU')) {
        txKind = 'income';
        baseCategory = 'transfers';
      } else if (upperMerchant.includes('CASHBACK') || upperMerchant.includes('REMISES')) {
        txKind = 'income';
        baseCategory = 'transfers';
      } else if (catDescRaw) {
        baseCategory = mapCategoryDescription(catDescRaw);
      }
      const categoryKey = resolveCategory(db, { categoryKey: baseCategory, merchantKey });

      const ref = refCol >= 0 ? String(r[refCol] ?? '').trim() : '';
      const externalId = ref
        ? `csv-${lastFour}:${ref}:${amountCents}`
        : `csv-${lastFour}:noref:${date}:${amountCents}:${merchant}`;

      const res = insertTransaction(db, {
        accountId, date, merchant, amountCents, kind: txKind,
        categoryKey, externalId,
      });
      if (res.inserted) {
        imported++;
        if (res.id) addedIds.push(res.id);
      } else skipped++;
    }
  });
  doImport(rows.slice(1));

  // Track the statement's end date as the sync point (matches the app's
  // long-standing "last synced = statement end date" convention).
  const syncAt = statementEndDate && isValidDate(statementEndDate) ? statementEndDate : todayLocal();
  db.prepare('UPDATE accounts SET last_sync_at = ? WHERE id = ?').run(syncAt, accountId);

  return { imported, skipped, addedIds };
}

// Automatically sync statement CSV file(s) from ~/Downloads for manual accounts.
// - Locates Downloads directory (respects DOWNLOADS_DIR, /downloads, or ~/Downloads).
// - Scans for .csv files, sorts them by modification time ascending.
// - Filters by matching card ending (account.last_four) and valid transaction CSV headers.
// - Performs idempotent import with deduplication (INSERT OR IGNORE on externalId).
// - Updates account last_sync_at to current timestamp.
// - Returns { ok, imported, skipped, filesCount, latestFile, message }.
export function syncAccountFromDownloads(db, accountId) {
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
  if (!account) throw notFound('account not found');

  let downloadsDir = process.env.DOWNLOADS_DIR;
  if (!downloadsDir || !existsSync(downloadsDir)) {
    if (existsSync('/downloads')) {
      downloadsDir = '/downloads';
    } else {
      const homeDownloads = join(homedir(), 'Downloads');
      if (existsSync(homeDownloads)) {
        downloadsDir = homeDownloads;
      }
    }
  }

  if (!downloadsDir || !existsSync(downloadsDir)) {
    return {
      ok: false,
      error: 'Downloads folder not accessible. Please ensure ~/Downloads exists or is mounted.',
    };
  }

  let entries;
  try {
    entries = readdirSync(downloadsDir, { withFileTypes: true });
  } catch (err) {
    return {
      ok: false,
      error: `Could not read Downloads directory (${downloadsDir}): ${err.message}`,
    };
  }

  const today = todayLocal();
  const csvFiles = [];
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) {
      const fullPath = join(downloadsDir, entry.name);
      try {
        const st = statSync(fullPath);
        const mtimeDate = todayLocal(new Date(st.mtimeMs));
        const birthDate = st.birthtimeMs ? todayLocal(new Date(st.birthtimeMs)) : null;
        // Only include files downloaded/modified today
        if (mtimeDate === today || birthDate === today) {
          csvFiles.push({ name: entry.name, fullPath, mtimeMs: st.mtimeMs });
        }
      } catch {
        // Ignore unreadable or locked files
      }
    }
  }

  if (csvFiles.length === 0) {
    return {
      ok: false,
      error: `No .csv statement files from today (${today}) found in Downloads. Please download your statement CSV first.`,
    };
  }

  // Sort by modification time ascending so older files are processed before newer files
  csvFiles.sort((a, b) => a.mtimeMs - b.mtimeMs);

  const lastFour = (account.last_four || '').trim();
  const matchingFiles = [];

  for (const file of csvFiles) {
    try {
      const text = readFileSync(file.fullPath, 'utf8');
      if (!text.trim()) continue;

      // Check card match: if account has last_four, file must mention it
      if (lastFour && !text.includes(lastFour)) {
        continue;
      }

      // Check CSV headers (case-insensitive check for date, merchant/description, amount)
      const firstLine = text.split(/\r?\n/)[0] || '';
      const headerLower = firstLine.toLowerCase();
      const hasDate = /date/.test(headerLower);
      const hasDesc = /description|merchant|detail/.test(headerLower);
      const hasAmt = /amount/.test(headerLower);

      if (hasDate && hasDesc && hasAmt) {
        matchingFiles.push({ ...file, text });
      }
    } catch {
      // Ignore unreadable files
    }
  }

  if (matchingFiles.length === 0) {
    const cardInfo = lastFour ? ` matching card ending in ${lastFour}` : '';
    return {
      ok: false,
      error: `No statement CSV files${cardInfo} found in Downloads. Please download your statement CSV from ${account.institution || 'your bank'}.`,
    };
  }

  let totalImported = 0;
  let totalSkipped = 0;
  const allAddedIds = [];
  const processedNames = [];

  for (const file of matchingFiles) {
    try {
      const res = importStatementCsv(db, { accountId, csvText: file.text });
      totalImported += res.imported;
      totalSkipped += res.skipped;
      if (Array.isArray(res.addedIds)) {
        allAddedIds.push(...res.addedIds);
      }
      processedNames.push(file.name);
    } catch (err) {
      console.warn(`[syncAccountFromDownloads] Error importing ${file.name}:`, err.message);
    }
  }

  if (processedNames.length === 0) {
    return {
      ok: false,
      error: `Found ${matchingFiles.length} candidate file(s), but none could be imported.`,
    };
  }

  const syncTime = nowLocalDateTime();
  db.prepare('UPDATE accounts SET last_sync_at = ? WHERE id = ?').run(syncTime, accountId);

  const latestFile = processedNames[processedNames.length - 1];
  let message = '';
  if (totalImported > 0) {
    message = `Imported ${totalImported} new transaction(s) (${totalSkipped} duplicates skipped) from ${processedNames.length} file(s) downloaded today. Latest: ${latestFile}`;
  } else {
    message = `Already up to date. Scanned ${processedNames.length} file(s) from today (latest: ${latestFile}), 0 new transactions (${totalSkipped} duplicates skipped).`;
  }

  return {
    ok: true,
    imported: totalImported,
    skipped: totalSkipped,
    addedIds: allAddedIds,
    filesCount: processedNames.length,
    latestFile,
    message,
  };
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

// GET /api/analysis/spending — by-category totals over a range.
// Refund-linked pairs always excluded; reimbursable controlled by
// includeReimbursable (default true: they stay visible in analysis).
export function analysisSpending(db, {
  start, end, accountId, institution, categoryKey,
  includeReimbursable = true, excludeFundMovements = true,
} = {}) {
  const where = [];
  const params = [];
  const effCat = effectiveCategoryExpr('t', 'p');
  if (start) { if (!isValidDate(start)) throw badRequest('start must be YYYY-MM-DD'); where.push('t.date >= ?'); params.push(start); }
  if (end) { if (!isValidDate(end)) throw badRequest('end must be YYYY-MM-DD'); where.push('t.date <= ?'); params.push(end); }
  if (accountId !== undefined) { where.push('t.account_id = ?'); params.push(accountId); }
  if (institution) { where.push('a.institution = ?'); params.push(institution); }
  if (categoryKey) { where.push(`${effCat} = ?`); params.push(categoryKey); }
  where.push(spendingWhere({ alias: 't', excludeFundMovements, excludeReimbursable: !includeReimbursable, excludePending: true, excludeRefunded: true }));

  const rows = db
    .prepare(
      `SELECT ${effCat} AS categoryKey, c.label, c.emoji, ${spendingSumExpr('t')} AS total
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN categories c ON c.key = ${effCat}
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       GROUP BY ${effCat}
       ORDER BY total DESC`
    )
    .all(...params);
  const byCategory = rows
    .filter((r) => r.total !== 0)
    .map((r) => ({ categoryKey: r.categoryKey, label: r.label ?? r.categoryKey, emoji: r.emoji ?? '', totalCents: r.total }));
  const totalCents = byCategory.reduce((s, r) => s + r.totalCents, 0);
  return { byCategory, totalCents };
}

// GET /api/analysis/trend — spending per month for the last N months
// (ending with the current month). Same exclusions as budgets: reimbursable
// excluded, refund pairs excluded, transfers excluded, pending excluded.
export function analysisTrend(db, months = 12) {
  const n = Math.min(Math.max(parseInt(months, 10) || 12, 1), 48);
  const current = todayLocal().slice(0, 7);
  const startMonth = shiftMonth(current, -(n - 1));
  const rows = db
    .prepare(
      `SELECT substr(t.date, 1, 7) AS ym, ${spendingSumExpr('t')} AS total
       FROM transactions t
       WHERE t.date >= ? AND t.date <= ?
         AND ${spendingWhere({ alias: 't', excludeFundMovements: true, excludeReimbursable: true, excludePending: true, excludeRefunded: true })}
       GROUP BY ym`
    )
    .all(`${startMonth}-01`, todayLocal());
  const byMonth = new Map(rows.map((r) => [r.ym, r.total]));
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = shiftMonth(startMonth, i);
    out.push({ month: m, totalCents: byMonth.get(m) ?? 0 });
  }
  return out;
}
