// routes/plaid.js — Plaid link + manual sync endpoints.
//
// NO timers, NO auto-sync anywhere in this server: every Plaid call happens
// only when one of these endpoints is hit.
import { Router } from 'express';
import { ah, badRequest } from './_util.js';
import {
  plaidConfigured, createLinkToken, exchangePublicToken,
  completeUpdateMode, removePlaidItem,
  syncAllItems, plaidItemPayload, plaidFriendlyError,
} from '../plaid.js';

export default function plaidRoutes(db) {
  const r = Router();

  // GET /api/plaid/status -> {configured, env, items:[{id,institutionName,lastSyncAt,lastError,needsReauth}]}
  r.get('/status', (req, res) => {
    const items = db.prepare('SELECT * FROM plaid_items ORDER BY id').all().map(plaidItemPayload);
    res.json({ configured: plaidConfigured(), env: process.env.PLAID_ENV || 'sandbox', items });
  });

  // POST /api/plaid/link-token { itemId?, accountId?, accountSelectionEnabled? }
  r.post('/link-token', ah(async (req, res) => {
    try {
      const { itemId, accountId, accountSelectionEnabled } = req.body ?? {};
      res.json(await createLinkToken(db, { itemId, accountId, accountSelectionEnabled }));
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: err.message });
    }
  }));

  // POST /api/plaid/exchange {publicToken} — ONLY for brand-new Item connections
  r.post('/exchange', ah(async (req, res) => {
    const { publicToken } = req.body ?? {};
    if (!publicToken) throw badRequest('publicToken is required');
    try {
      res.json({ ok: true, ...(await exchangePublicToken(db, publicToken)) });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: plaidFriendlyError(err) });
    }
  }));

  // POST /api/plaid/update-complete {itemId} — after Update Mode (2FA / account selection) finishes (0 quota used)
  r.post('/update-complete', ah(async (req, res) => {
    const { itemId } = req.body ?? {};
    try {
      res.json({ ok: true, ...(await completeUpdateMode(db, itemId)) });
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: plaidFriendlyError(err) });
    }
  }));

  // DELETE /api/plaid/items/:id — Rule 6: Clean Up via /item/remove API
  r.delete('/items/:id', ah(async (req, res) => {
    try {
      res.json(await removePlaidItem(db, req.params.id));
    } catch (err) {
      res.status(err.status || 500).json({ ok: false, error: plaidFriendlyError(err) });
    }
  }));

  // POST /api/plaid/sync — sync every linked item.
  r.post('/sync', ah(async (req, res) => {
    if (!plaidConfigured()) {
      return res.json({ ok: false, error: 'Plaid is not configured. Set PLAID_CLIENT_ID, PLAID_SECRET and PLAID_ENV in your .env to enable bank sync.' });
    }
    const items = await syncAllItems(db);
    const added = items.reduce((s, i) => s + (i.added || 0), 0);
    const addedIds = items.flatMap((i) => i.addedIds || []);
    const failed = items.filter((i) => !i.ok);
    res.json({
      ok: failed.length === 0,
      added,
      addedIds,
      error: failed.length ? failed.map((f) => `${f.institutionName}: ${f.error}`).join(' · ') : undefined,
      items,
    });
  }));

  return r;
}

