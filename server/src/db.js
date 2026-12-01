// db.js — SQLite setup for the self-hosted budgeting app.
//
// Module contract (the import-script builder depends on this — match exactly):
//   - openDb()             reads DATA_DIR env (default <repo>/data), creates the dir,
//                          opens budget.db, runs schema + seeds, returns the db handle.
//   - initSchema(db)       runs the DDL below (idempotent).
//   - BUILTIN_CATEGORIES   [{key,label,emoji}] seeded with builtin=1.
//   - normalizeMerchant()  merchant normalization (see below).

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

export const BUILTIN_CATEGORIES = [
  { key: 'groceries', label: 'Groceries', emoji: '🛒' },
  { key: 'dining', label: 'Dining', emoji: '🍽️' },
  { key: 'transport', label: 'Transport', emoji: '🚗' },
  { key: 'shopping', label: 'Shopping', emoji: '🛍️' },
  { key: 'housing', label: 'Housing', emoji: '🏠' },
  { key: 'bills', label: 'Bills', emoji: '🧾' },
  { key: 'utilities', label: 'Utilities', emoji: '💡' },
  { key: 'insurance', label: 'Insurance', emoji: '🛡️' },
  { key: 'health', label: 'Health', emoji: '⚕️' },
  { key: 'pets', label: 'Pets', emoji: '🐾' },
  { key: 'entertainment', label: 'Entertainment', emoji: '🎬' },
  { key: 'travel', label: 'Travel', emoji: '✈️' },
  { key: 'education', label: 'Education', emoji: '🎓' },
  { key: 'gifts', label: 'Gifts', emoji: '🎁' },
  { key: 'income', label: 'Income', emoji: '💰' },
  { key: 'refund', label: 'Refund', emoji: '↩️' },
  { key: 'transfers', label: 'Transfers', emoji: '🔄' },
  { key: 'other', label: 'Other', emoji: '📦' },
];

// normalizeMerchant(name): trim, collapse internal whitespace, then uppercase.
// The result IS the merchant_key used for merchant_rules matching.
// Additionally, strip a LEADING run of digits only when it is immediately
// followed by a letter (e.g. "123456ACME PYT" -> "ACME PYT"; "7-Eleven"
// unchanged because the digit is followed by '-'; "123" unchanged because no
// letter follows). The digit scan is done manually, no regex, so behaviour is
// explicit for cases like "123 Main St" (digit run followed by a space: kept).
export function normalizeMerchant(name) {
  if (name === null || name === undefined) return '';
  const raw = String(name);

  // 1. Trim + collapse internal whitespace (manual scan).
  let collapsed = '';
  let inSpace = true; // leading whitespace counts as "already in space" -> trimmed
  for (const ch of raw) {
    const isWs = ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
    if (isWs) {
      if (!inSpace) {
        collapsed += ' ';
        inSpace = true;
      }
    } else {
      collapsed += ch;
      inSpace = false;
    }
  }
  if (collapsed.endsWith(' ')) collapsed = collapsed.slice(0, -1);

  // 2. Strip a leading digit run only when immediately followed by a letter.
  let i = 0;
  while (i < collapsed.length && collapsed[i] >= '0' && collapsed[i] <= '9') i++;
  if (i > 0 && i < collapsed.length) {
    const next = collapsed[i];
    // ASCII letters only (documented limitation; accented letters won't trigger).
    const isLetter = (next >= 'A' && next <= 'Z') || (next >= 'a' && next <= 'z');
    if (isLetter) {
      collapsed = collapsed.slice(i);
      let j = 0;
      while (j < collapsed.length && collapsed[j] === ' ') j++;
      collapsed = collapsed.slice(j);
    }
  }

  // 3. Uppercase -> the merchant_key.
  return collapsed.toUpperCase();
}

const DDL = `
CREATE TABLE IF NOT EXISTS categories (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  builtin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  last_four TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'cash' CHECK (kind IN ('credit','cash','other')),
  is_manual INTEGER NOT NULL DEFAULT 0,
  balance_cents INTEGER NOT NULL DEFAULT 0,
  limit_cents INTEGER NOT NULL DEFAULT 0,
  last_sync_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  budget_category_key TEXT REFERENCES categories(key),
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  date TEXT NOT NULL,
  merchant TEXT NOT NULL DEFAULT '',
  merchant_key TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
  category_key TEXT NOT NULL DEFAULT 'other' REFERENCES categories(key),
  reimbursable INTEGER NOT NULL DEFAULT 0,
  pending INTEGER NOT NULL DEFAULT 0,
  project_id INTEGER REFERENCES projects(id),
  external_id TEXT UNIQUE,
  plaid_id TEXT UNIQUE,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_tx_account_date ON transactions(account_id, date);
CREATE INDEX IF NOT EXISTS idx_tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_tx_merchant_key ON transactions(merchant_key);
CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_key TEXT NOT NULL REFERENCES categories(key),
  period TEXT NOT NULL CHECK (period IN ('monthly','annual')),
  limit_cents INTEGER NOT NULL,
  UNIQUE (category_key, period)
);
CREATE TABLE IF NOT EXISTS merchant_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_key TEXT NOT NULL UNIQUE,
  category_key TEXT NOT NULL REFERENCES categories(key)
);
CREATE TABLE IF NOT EXISTS refund_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  refund_tx_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id),
  original_tx_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id)
);
CREATE TABLE IF NOT EXISTS plaid_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_name TEXT NOT NULL,
  access_token TEXT NOT NULL,
  cursor TEXT,
  last_sync_at TEXT,
  last_error TEXT
);
-- Extra (not in the base contract DDL): maps a local account to the Plaid
-- item + remote account_id it was created from, so /sync can target the
-- right item instead of guessing by institution name alone.
CREATE TABLE IF NOT EXISTS plaid_account_links (
  local_account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  plaid_item_id INTEGER NOT NULL REFERENCES plaid_items(id) ON DELETE CASCADE,
  plaid_account_id TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plaid_link_item_acct
  ON plaid_account_links(plaid_item_id, plaid_account_id);
`;

// initSchema(db): run the DDL and seed built-in categories. Idempotent —
// safe to call on an existing database (INSERT OR IGNORE for seeds).
export function initSchema(db) {
  db.exec(DDL);
  const projCols = new Set(db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name));
  if (!projCols.has('emoji')) {
    db.exec("ALTER TABLE projects ADD COLUMN emoji TEXT NOT NULL DEFAULT ''");
  }
  if (!projCols.has('budget_category_key')) {
    db.exec('ALTER TABLE projects ADD COLUMN budget_category_key TEXT REFERENCES categories(key)');
  }
  const acctCols = new Set(db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name));
  if (!acctCols.has('disabled')) {
    db.exec('ALTER TABLE accounts ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
  }
  const seed = db.prepare(
    'INSERT OR IGNORE INTO categories (key, label, emoji, builtin) VALUES (?, ?, ?, 1)'
  );
  const seedAll = db.transaction((cats) => {
    for (const c of cats) seed.run(c.key, c.label, c.emoji);
  });
  seedAll(BUILTIN_CATEGORIES);
}

// openDb(): resolve DATA_DIR (default <repo>/data), create it, open
// budget.db, run schema + seeds, return the db handle.
export function openDb() {
  const dataDir = resolve(process.env.DATA_DIR || resolve(REPO_ROOT, 'data'));
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(resolve(dataDir, 'budget.db'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  return db;
}

export { REPO_ROOT };
