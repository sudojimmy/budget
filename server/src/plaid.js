// plaid.js — Plaid integration (manual sync only: no timers, no auto-sync).
//
// Uses the user's OWN Plaid credentials from env:
//   PLAID_CLIENT_ID, PLAID_SECRET, PLAID_ENV (sandbox|development|production)
// When they are missing, sync endpoints return {ok:false, error:"Plaid is not
// configured..."} instead of attempting anything.
//
// Amount convention: Plaid reports positive amounts as money OUT of the
// account, so positive -> kind='expense', negative -> kind='income'.
// Dedup is by plaid_id (UNIQUE); INSERT OR IGNORE keeps re-syncs idempotent.

import { Configuration, PlaidApi, PlaidEnvironments, Products, CountryCode } from 'plaid';
import { insertTransaction, nowLocalDateTime } from './logic.js';
import { normalizeMerchant } from './db.js';
import { HttpError } from './logic.js';

export function plaidConfigured() {
  return !!(process.env.PLAID_CLIENT_ID && process.env.PLAID_SECRET);
}

function plaidEnvName() {
  const e = String(process.env.PLAID_ENV || 'sandbox').toLowerCase();
  if (e === 'production') return PlaidEnvironments.Production;
  if (e === 'development') return PlaidEnvironments.Development;
  return PlaidEnvironments.Sandbox;
}

let _client = null;
export function getPlaidClient() {
  if (!plaidConfigured()) {
    throw new HttpError(400, 'Plaid is not configured. Set PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV in your .env to enable bank sync.');
  }
  if (!_client) {
    const config = new Configuration({
      basePath: plaidEnvName(),
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': process.env.PLAID_CLIENT_ID,
          'PLAID-SECRET': process.env.PLAID_SECRET,
        },
      },
    });
    _client = new PlaidApi(config);
  }
  return _client;
}

// Map a Plaid API error to a plain-language message for the UI.
export function plaidFriendlyError(err) {
  const data = err?.response?.data;
  const code = data?.error_code || err?.code;
  const type = data?.error_type;
  const msg = data?.error_message || err?.message || 'Plaid request failed';
  const displayMsg = data?.display_message;

  if (code === 'ITEM_LOGIN_REQUIRED') {
    return `ITEM_LOGIN_REQUIRED: Bank login or 2FA expired — click "Re-auth 2FA (0 Quota)" to refresh in-place.${displayMsg ? ` (${displayMsg})` : ''}`;
  }
  if (code === 'INSTITUTION_DOWN' || code === 'INSTITUTION_NOT_RESPONDING') {
    return `${code}: The bank's servers are temporarily unavailable or not responding. (${displayMsg || msg})`;
  }
  if (code === 'RATE_LIMIT_EXCEEDED') {
    return `${code}: Plaid rate limit reached — please wait a few minutes and try again. (${ msg })`;
  }
  if (code) {
    const detail = displayMsg && displayMsg !== msg ? `${displayMsg} — ${msg}` : msg;
    return `Plaid ${type ? `${type} / ` : ''}${code}: ${detail}`;
  }
  return `Sync error: ${msg}`;
}

export function normInstitution(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function institutionsMatch(a, b) {
  const na = normInstitution(a);
  const nb = normInstitution(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(nb) || nb.startsWith(na);
}

export function plaidItemPayload(item) {
  const err = item.last_error || null;
  return {
    id: item.id,
    institutionName: item.institution_name,
    lastSyncAt: item.last_sync_at,
    lastError: err,
    needsReauth: !!(err && (err.includes('ITEM_LOGIN_REQUIRED') || err.includes('reconnection') || err.includes('2FA'))),
  };
}

// Find the plaid item for a local account: prefer the explicit link, fall
// back to matching institution name (tolerant of "Wealthsimple" vs "Wealthsimple (Canada)").
export function findItemForAccount(db, account) {
  const link = db.prepare('SELECT plaid_item_id FROM plaid_account_links WHERE local_account_id = ?').get(account.id);
  if (link) {
    const item = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(link.plaid_item_id);
    if (item) return item;
  }
  const items = db.prepare('SELECT * FROM plaid_items ORDER BY id DESC').all();
  return items.find((it) => institutionsMatch(it.institution_name, account.institution)) || null;
}

// POST /api/plaid/link-token -> {link_token, mode, itemId}
// Supports:
//  1) Update Mode (Rule 4 & Rule 5): pass { itemId } or { accountId }, optionally
//     { accountSelectionEnabled: true }. Uses existing access_token and costs 0 Item quota.
//  2) New Item Mode: only when connecting a brand-new institution for the first time.
export async function createLinkToken(db, { itemId, accountId, accountSelectionEnabled = false } = {}) {
  const client = getPlaidClient();
  let targetItem = null;
  if (itemId) {
    targetItem = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(Number(itemId));
    if (!targetItem) throw new HttpError(404, 'Plaid item not found');
  } else if (accountId) {
    const acct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(accountId));
    if (!acct) throw new HttpError(404, 'Account not found');
    targetItem = findItemForAccount(db, acct);
    if (!targetItem) throw new HttpError(400, `No existing Plaid item found for ${acct.institution}. Connect the institution first.`);
  }

  const isUpdate = !!targetItem;
  const baseRequest = {
    user: { client_user_id: 'budget-app-user' },
    client_name: 'Budgeting App',
    country_codes: [CountryCode.Ca, CountryCode.Us],
    language: 'en',
    ...(isUpdate
      ? {
          access_token: targetItem.access_token,
          ...(accountSelectionEnabled ? { update: { account_selection_enabled: true } } : {}),
        }
      : {
          products: [Products.Transactions],
          transactions: { days_requested: 90 },
        }),
  };

  const redirectUri = process.env.PLAID_REDIRECT_URI;
  try {
    const req = redirectUri ? { ...baseRequest, redirect_uri: redirectUri } : baseRequest;
    const resp = await client.linkTokenCreate(req);
    return { link_token: resp.data.link_token, mode: isUpdate ? 'update' : 'create', itemId: targetItem?.id || null };
  } catch (err) {
    const code = err?.response?.data?.error_code;
    const msg = err?.response?.data?.error_message || '';
    if (redirectUri && code === 'INVALID_FIELD' && /redirect.?uri/i.test(msg)) {
      console.warn(`⚠️  PLAID_REDIRECT_URI "${redirectUri}" not registered in Plaid Dashboard; retrying linkTokenCreate without it.`);
      const resp = await client.linkTokenCreate(baseRequest);
      return { link_token: resp.data.link_token, mode: isUpdate ? 'update' : 'create', itemId: targetItem?.id || null };
    }
    throw new HttpError(400, plaidFriendlyError(err));
  }
}

async function resolveInstitutionName(client, accessToken) {
  try {
    const itemResp = await client.itemGet({ access_token: accessToken });
    const institutionId = itemResp.data.item?.institution_id;
    if (!institutionId) return 'Plaid institution';
    const instResp = await client.institutionsGetById({
      institution_id: institutionId,
      country_codes: [CountryCode.Ca, CountryCode.Us],
    });
    return instResp.data.institution?.name || 'Plaid institution';
  } catch {
    return 'Plaid institution';
  }
}

function plaidAccountKind(acct) {
  const t = String(acct.type || '').toLowerCase();
  if (t === 'credit') return 'credit';
  if (t === 'depository') return 'cash';
  return 'other';
}

// Create or update local accounts for a Plaid item, matched by explicit link
// first, then (institution_name match, mask/last4).
function syncPlaidAccounts(db, item, plaidAccounts) {
  const now = nowLocalDateTime();
  const upsertLink = db.prepare(
    'INSERT INTO plaid_account_links (local_account_id, plaid_item_id, plaid_account_id) VALUES (?, ?, ?) ' +
    'ON CONFLICT(local_account_id) DO UPDATE SET plaid_item_id = excluded.plaid_item_id, plaid_account_id = excluded.plaid_account_id'
  );
  const allActiveAccounts = db.prepare('SELECT * FROM accounts WHERE archived = 0').all();

  for (const acct of plaidAccounts) {
    const lastFour = acct.mask || '';
    // 1. Check explicit link first
    let local = localAccountForPlaidAccount(db, item, acct.account_id);
    // 2. Match by institution + last_four (tolerant of "Wealthsimple" vs "Wealthsimple (Canada)")
    if (!local && lastFour) {
      local = allActiveAccounts.find(
        (a) => !a.is_manual && a.last_four === lastFour && institutionsMatch(a.institution, item.institution_name)
      );
    }
    // 3. Fallback: match by institution + account name (for accounts where mask changed or was empty)
    if (!local && acct.name) {
      local = allActiveAccounts.find(
        (a) => !a.is_manual && institutionsMatch(a.institution, item.institution_name) &&
          a.name.toLowerCase() === String(acct.name).toLowerCase()
      );
    }

    const balanceCents = Math.round(Number(acct.balances?.current ?? 0) * 100);
    const limitCents = acct.balances?.limit != null ? Math.round(Number(acct.balances.limit) * 100) : 0;
    if (!local) {
      const res = db
        .prepare(
          'INSERT INTO accounts (name, institution, last_four, kind, is_manual, balance_cents, limit_cents, last_sync_at, archived) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 0)'
        )
        .run(acct.name || 'Plaid account', item.institution_name, lastFour, plaidAccountKind(acct), balanceCents, limitCents, now);
      local = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(res.lastInsertRowid));
      allActiveAccounts.push(local);
    } else {
      db.prepare('UPDATE accounts SET balance_cents = ?, limit_cents = ?, last_sync_at = ? WHERE id = ?')
        .run(balanceCents, local.limit_cents || limitCents, now, local.id);
    }
    upsertLink.run(local.id, item.id, acct.account_id);
  }
}

function localAccountForPlaidAccount(db, item, plaidAccountId) {
  const link = db
    .prepare('SELECT local_account_id FROM plaid_account_links WHERE plaid_item_id = ? AND plaid_account_id = ?')
    .get(item.id, plaidAccountId);
  if (!link) return null;
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(link.local_account_id);
}

function plaidTxToInsert(item, tx) {
  // Skip zero-amount noise; PLAID positive = money out = expense.
  if (!tx.amount || tx.amount === 0) return null;
  const amountCents = Math.round(Math.abs(tx.amount) * 100);
  const kind = tx.amount > 0 ? 'expense' : 'income';
  const merchant = String(tx.merchant_name || tx.name || '').trim().replace(/\s+/g, ' ');
  const merchantKey = normalizeMerchant(merchant);
  const pfc = tx.personal_finance_category || {};
  return {
    merchant,
    merchantKey,
    amountCents,
    kind,
    date: tx.date,
    pending: !!tx.pending,
    plaidId: tx.transaction_id,
    plaidPrimary: pfc.primary,
    plaidDetailed: pfc.detailed,
  };
}

// Run /transactions/sync for one item.
// Uses accountsGet (cached balances, 0 Balance scrape quota) instead of accountsBalanceGet.
// Also links pre-existing imported historical transactions (where plaid_id IS NULL)
// on (account_id, date, amount_cents, kind) so re-syncing never duplicates imported history.
export async function syncItem(db, item) {
  const client = getPlaidClient();
  let cursor = item.cursor || undefined;
  let added = 0;
  let modified = 0;
  let removed = 0;
  let hasMore = true;
  const addedIds = [];

  // Use cached balances via accountsGet (does not trigger synchronous bank scrape or burn Balance quota).
  const acctResp = await client.accountsGet({ access_token: item.access_token });
  syncPlaidAccounts(db, item, acctResp.data.accounts || []);

  const findExistingByPlaidId = db.prepare('SELECT id FROM transactions WHERE plaid_id = ?');
  const findHistoricalMatch = db.prepare(
    'SELECT id FROM transactions WHERE account_id = ? AND date = ? AND amount_cents = ? AND kind = ? AND plaid_id IS NULL LIMIT 1'
  );
  const findFuzzyHistoricalMatch = db.prepare(
    `SELECT id FROM transactions
     WHERE account_id = ? AND amount_cents = ? AND kind = ? AND plaid_id IS NULL
       AND date >= date(?, '-3 days') AND date <= date(?, '+3 days')
     ORDER BY ABS(julianday(date) - julianday(?)) ASC LIMIT 1`
  );
  const attachPlaidId = db.prepare('UPDATE transactions SET plaid_id = ?, pending = ? WHERE id = ?');

  while (hasMore) {
    const resp = await client.transactionsSync({ access_token: item.access_token, cursor, count: 100 });
    const data = resp.data;
    cursor = data.next_cursor;
    hasMore = !!data.has_more;

    db.transaction(() => {
      for (const tx of data.added || []) {
        const parsed = plaidTxToInsert(item, tx);
        if (!parsed) continue;
        const local = localAccountForPlaidAccount(db, item, tx.account_id);
        if (!local) continue; // account not linked locally; skip

        // 1. Already synced by plaid_id?
        if (findExistingByPlaidId.get(parsed.plaidId)) continue;

        // 2. Matches an imported historical transaction (plaid_id IS NULL)? Attach plaid_id in-place.
        let hist = findHistoricalMatch.get(local.id, parsed.date, parsed.amountCents, parsed.kind);
        if (!hist) {
          hist = findFuzzyHistoricalMatch.get(local.id, parsed.amountCents, parsed.kind, parsed.date, parsed.date, parsed.date);
        }
        if (hist) {
          attachPlaidId.run(parsed.plaidId, parsed.pending ? 1 : 0, hist.id);
          continue;
        }

        const res = insertTransaction(db, {
          accountId: local.id,
          date: parsed.date,
          merchant: parsed.merchant,
          amountCents: parsed.amountCents,
          kind: parsed.kind,
          pending: parsed.pending,
          plaidId: parsed.plaidId,
          plaidPrimary: parsed.plaidPrimary,
          plaidDetailed: parsed.plaidDetailed,
        });
        if (res.inserted) {
          added++;
          if (res.id) addedIds.push(res.id);
        }
      }
      const upd = db.prepare(
        'UPDATE transactions SET amount_cents = ?, kind = ?, date = ?, merchant = ?, merchant_key = ?, pending = ? WHERE plaid_id = ?'
      );
      for (const tx of data.modified || []) {
        const parsed = plaidTxToInsert(item, tx);
        if (!parsed) continue;
        const r = upd.run(parsed.amountCents, parsed.kind, parsed.date, parsed.merchant, parsed.merchantKey, parsed.pending ? 1 : 0, parsed.plaidId);
        if (r.changes > 0) modified++;
      }
      const del = db.prepare('DELETE FROM transactions WHERE plaid_id = ?');
      for (const tx of data.removed || []) {
        const r = del.run(tx.transaction_id);
        if (r.changes > 0) removed++;
      }
      // Persist cursor after every page so an interrupted sync can resume.
      db.prepare('UPDATE plaid_items SET cursor = ?, last_sync_at = ?, last_error = NULL WHERE id = ?')
        .run(cursor, nowLocalDateTime(), item.id);
    })();
  }

  return { added, modified, removed, addedIds };
}

// POST /api/plaid/exchange {publicToken} -> exchange ONLY for brand-new Item connections.
export async function exchangePublicToken(db, publicToken) {
  if (!publicToken) throw new HttpError(400, 'publicToken is required');
  const client = getPlaidClient();
  const exResp = await client.itemPublicTokenExchange({ public_token: publicToken });
  const accessToken = exResp.data.access_token;
  const institutionName = await resolveInstitutionName(client, accessToken);

  const allItems = db.prepare('SELECT * FROM plaid_items ORDER BY id DESC').all();
  const existing = allItems.find((it) => institutionsMatch(it.institution_name, institutionName));
  let item;
  if (existing) {
    // Clean up old Plaid item on Plaid's servers if a new token was exchanged for the same institution
    if (existing.access_token && existing.access_token !== accessToken) {
      try { await client.itemRemove({ access_token: existing.access_token }); } catch { /* ignore */ }
    }
    // Reset cursor to NULL because a new access_token / item_id cannot use the old item's cursor.
    db.prepare('UPDATE plaid_items SET access_token = ?, cursor = NULL, last_error = NULL WHERE id = ?').run(accessToken, existing.id);
    item = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(existing.id);
  } else {
    const res = db.prepare('INSERT INTO plaid_items (institution_name, access_token, last_sync_at) VALUES (?, ?, ?)')
      .run(institutionName, accessToken, nowLocalDateTime());
    item = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(Number(res.lastInsertRowid));
  }

  const syncResult = await syncItem(db, item);
  return { item: plaidItemPayload(db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(item.id)), ...syncResult };
}

// POST /api/plaid/update-complete {itemId} -> called after Update Mode (2FA / account selection)
// succeeds in Plaid Link. Costs 0 Item quota (no public_token exchange) and immediately syncs.
export async function completeUpdateMode(db, itemId) {
  const item = itemId
    ? db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(Number(itemId))
    : db.prepare('SELECT * FROM plaid_items ORDER BY id DESC LIMIT 1').get();
  if (!item) throw new HttpError(404, 'Plaid item not found');
  db.prepare('UPDATE plaid_items SET last_error = NULL WHERE id = ?').run(item.id);
  const syncResult = await syncItem(db, item);
  return { item: plaidItemPayload(db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(item.id)), ...syncResult };
}

// DELETE /api/plaid/items/:id -> Rule 6: Clean Up via /item/remove API
export async function removePlaidItem(db, itemId) {
  const item = db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(Number(itemId));
  if (!item) throw new HttpError(404, 'Plaid item not found');
  if (plaidConfigured() && item.access_token) {
    const client = getPlaidClient();
    await client.itemRemove({ access_token: item.access_token });
  }
  db.prepare('DELETE FROM plaid_account_links WHERE plaid_item_id = ?').run(item.id);
  db.prepare('DELETE FROM plaid_items WHERE id = ?').run(item.id);
  return { ok: true, removedId: item.id };
}

export async function syncAllItems(db) {
  const items = db.prepare('SELECT * FROM plaid_items ORDER BY id').all();
  const results = [];
  for (const item of items) {
    try {
      const r = await syncItem(db, item);
      // Also update last_sync_at on all linked local accounts
      const now = nowLocalDateTime();
      db.prepare(
        'UPDATE accounts SET last_sync_at = ? WHERE id IN (SELECT local_account_id FROM plaid_account_links WHERE plaid_item_id = ?)'
      ).run(now, item.id);
      results.push({ ...plaidItemPayload(db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(item.id)), ok: true, ...r });
    } catch (err) {
      const message = plaidFriendlyError(err);
      db.prepare('UPDATE plaid_items SET last_error = ? WHERE id = ?').run(message, item.id);
      results.push({ ...plaidItemPayload(db.prepare('SELECT * FROM plaid_items WHERE id = ?').get(item.id)), ok: false, error: message });
    }
  }

  // Also check if any non-manual active account has no Plaid item linked at all
  const nonManualAccounts = db.prepare('SELECT * FROM accounts WHERE is_manual = 0 AND archived = 0').all();
  const reportedUnlinked = new Set();
  for (const acct of nonManualAccounts) {
    const linkedItem = findItemForAccount(db, acct);
    if (!linkedItem) {
      const instLabel = acct.institution || acct.name || `Account #${acct.id}`;
      const key = normInstitution(instLabel) || instLabel;
      if (!reportedUnlinked.has(key)) {
        reportedUnlinked.add(key);
        results.push({
          id: null,
          institutionName: instLabel,
          lastSyncAt: acct.last_sync_at || null,
          lastError: `No Plaid connection (access token) is linked for ${instLabel}. Use "+ Connect New Institution" below to link it.`,
          needsReauth: false,
          ok: false,
          error: `No Plaid connection (access token) is linked for ${instLabel}. Use "+ Connect New Institution" below to link it.`,
        });
      }
    }
  }

  return results;
}

