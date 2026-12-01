// routes/accounts.js — account CRUD, archive, per-account Plaid sync.
import { Router } from 'express';
import { ah, qint, notFound, badRequest } from './_util.js';
import { listAccounts, accountPayload, isValidDate, syncAccountFromDownloads } from '../logic.js';
import { findItemForAccount, syncItem, plaidConfigured, plaidFriendlyError, plaidItemPayload } from '../plaid.js';
import { nowLocalDateTime } from '../logic.js';

const KINDS = ['credit', 'cash', 'other'];

export default function accountsRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(listAccounts(db, { includeArchived: false }));
  });

  r.get('/:id', ah(async (req, res) => {
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(qint(req.params.id));
    if (!account) throw notFound('account not found');
    res.json(accountPayload(db, account));
  }));

  r.post('/', ah(async (req, res) => {
    const { name, institution = '', lastFour = '', kind = 'cash' } = req.body ?? {};
    if (!name || !String(name).trim()) throw badRequest('name is required');
    if (!KINDS.includes(kind)) throw badRequest(`kind must be one of ${KINDS.join(', ')}`);
    const result = db
      .prepare('INSERT INTO accounts (name, institution, last_four, kind, is_manual, archived) VALUES (?, ?, ?, ?, 1, 0)')
      .run(String(name).trim(), String(institution ?? ''), String(lastFour ?? ''), kind);
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(result.lastInsertRowid));
    res.status(201).json(accountPayload(db, account));
  }));

  r.patch('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!account) throw notFound('account not found');
    const { name, balanceCents, limitCents, disabled } = req.body ?? {};
    const updates = [];
    const params = [];
    if (name !== undefined) {
      if (!String(name).trim()) throw badRequest('name cannot be empty');
      updates.push('name = ?'); params.push(String(name).trim());
    }
    if (balanceCents !== undefined) {
      if (!Number.isInteger(balanceCents)) throw badRequest('balanceCents must be an integer');
      updates.push('balance_cents = ?'); params.push(balanceCents);
    }
    if (limitCents !== undefined) {
      if (!Number.isInteger(limitCents)) throw badRequest('limitCents must be an integer');
      updates.push('limit_cents = ?'); params.push(limitCents);
    }
    if (disabled !== undefined) {
      updates.push('disabled = ?'); params.push(disabled ? 1 : 0);
    }
    if (!updates.length) throw badRequest('nothing to update');
    params.push(id);
    db.prepare(`UPDATE accounts SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    res.json(accountPayload(db, db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)));
  }));

  r.post('/:id/archive', ah(async (req, res) => {
    const id = qint(req.params.id);
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!account) throw notFound('account not found');
    db.prepare('UPDATE accounts SET archived = 1 WHERE id = ?').run(id);
    res.json(accountPayload(db, db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)));
  }));

  r.post('/:id/unarchive', ah(async (req, res) => {
    const id = qint(req.params.id);
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!account) throw notFound('account not found');
    db.prepare('UPDATE accounts SET archived = 0 WHERE id = ?').run(id);
    res.json(accountPayload(db, db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)));
  }));

  // POST /api/accounts/:id/sync-downloads -> {ok, imported, skipped, filesCount, latestFile, message, error?}
  // Syncs manual statement CSVs from ~/Downloads.
  r.post('/:id/sync-downloads', ah(async (req, res) => {
    const id = qint(req.params.id);
    const result = syncAccountFromDownloads(db, id);
    res.json(result);
  }));

  // POST /api/accounts/:id/sync -> {ok, added, modified, removed, error?}
  // Manual accounts automatically sync from Downloads; linked accounts Plaid-sync.
  r.post('/:id/sync', ah(async (req, res) => {
    const id = qint(req.params.id);
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
    if (!account) throw notFound('account not found');
    if (account.is_manual) {
      const result = syncAccountFromDownloads(db, id);
      return res.json(result);
    }
    if (!plaidConfigured()) {
      return res.json({ ok: false, error: 'Plaid is not configured. Set PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV in your .env to enable bank sync.' });
    }
    const item = findItemForAccount(db, account);
    if (!item) {
      const inst = account.institution || account.name;
      return res.json({
        ok: false,
        error: `No Plaid connection (access token) is linked for ${inst}. Scroll down to the Plaid section and click "+ Connect New Institution" to link ${inst}.`,
      });
    }
    try {
      const result = await syncItem(db, item);
      db.prepare('UPDATE accounts SET last_sync_at = ? WHERE id = ?').run(nowLocalDateTime(), id);
      res.json({ ok: true, ...result });
    } catch (err) {
      const message = plaidFriendlyError(err);
      db.prepare('UPDATE plaid_items SET last_error = ? WHERE id = ?').run(message, item.id);
      res.json({ ok: false, error: message });
    }
  }));

  return r;
}
