// routes/import.js — Statement CSV import.
import { Router } from 'express';
import { ah, badRequest } from './_util.js';
import { importStatementCsv } from '../logic.js';

export default function importRoutes(db) {
  const r = Router();

  // POST /api/import/csv {accountId, csvText, statementEndDate}
  // -> {imported, skipped}. INSERT OR IGNORE on external_id keeps re-imports
  // idempotent. Updates the account's last_sync_at to the statement end date.
  r.post('/csv', ah(async (req, res) => {
    const { accountId, csvText, statementEndDate } = req.body ?? {};
    if (!Number.isInteger(accountId) || accountId <= 0) throw badRequest('accountId is required');
    if (typeof csvText !== 'string' || !csvText.trim()) throw badRequest('csvText is required');
    res.json(importStatementCsv(db, { accountId, csvText, statementEndDate }));
  }));

  return r;
}
