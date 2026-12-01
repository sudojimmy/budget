// routes/transactions.js — transaction listing/edit, batch edit, refund links.
import { Router } from 'express';
import { ah, qbool, qint, notFound, badRequest } from './_util.js';
import {
  listTransactions, getTxById,
  refundCandidates, listRefundLinks, createRefundLink, updateRefundLink, deleteRefundLink,
  categoryExists, lookupMerchantRule, isValidDate,
} from '../logic.js';
import { normalizeMerchant } from '../db.js';

export default function transactionsRoutes(db) {
  const r = Router();

  // GET /api/transactions?start=&end=&accountId=&institution=&categoryKey=
  //   &merchantKey=&merchantLike=&reimbursable=&pending=
  //   &excludeFundMovements=true&hideRefunded=true
  r.get('/', ah(async (req, res) => {
    const q = req.query;
    const filters = {
      start: q.start,
      end: q.end,
      institution: q.institution,
      categoryKey: q.categoryKey,
      merchantKey: q.merchantKey,
      merchantLike: q.merchantLike,
      limit: q.limit,
      excludeFundMovements: qbool(q.excludeFundMovements, false),
      hideRefunded: qbool(q.hideRefunded, false),
      unbudgeted: qbool(q.unbudgeted, false),
    };
    if (q.accountId !== undefined && q.accountId !== '') filters.accountId = qint(q.accountId, 'accountId');
    if (q.projectId !== undefined && q.projectId !== '') filters.projectId = qint(q.projectId, 'projectId');
    if (q.reimbursable !== undefined && q.reimbursable !== '') filters.reimbursable = qbool(q.reimbursable);
    if (q.pending !== undefined && q.pending !== '') filters.pending = qbool(q.pending);
    res.json(listTransactions(db, filters));
  }));

  r.get('/:id', ah(async (req, res) => {
    const tx = getTxById(db, qint(req.params.id));
    if (!tx) throw notFound('transaction not found');
    res.json(tx);
  }));

// Manual transaction entry is intentionally not supported: all transactions
// come from Plaid sync or CSV statement import. (No POST /api/transactions.)

  r.patch('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const tx = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (!tx) throw notFound('transaction not found');
    const b = req.body ?? {};
    const updates = [];
    const params = [];
    if (b.categoryKey !== undefined) {
      if (!categoryExists(db, b.categoryKey)) throw badRequest('unknown categoryKey');
      updates.push('category_key = ?'); params.push(b.categoryKey);
    }
    if (b.reimbursable !== undefined) { updates.push('reimbursable = ?'); params.push(b.reimbursable ? 1 : 0); }
    if (b.notes !== undefined) { updates.push('notes = ?'); params.push(String(b.notes ?? '')); }
    if (b.projectId !== undefined) {
      if (b.projectId !== null) {
        const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(b.projectId);
        if (!p) throw badRequest('unknown projectId');
      }
      updates.push('project_id = ?'); params.push(b.projectId);
    }
    if (!updates.length) throw badRequest('nothing to update');
    params.push(id);
    let merchantUpdated = 0;
    db.transaction(() => {
      db.prepare(`UPDATE transactions SET ${updates.join(', ')} WHERE id = ?`).run(...params);
      if (b.applyToMerchant && b.categoryKey && tx.merchant_key) {
        const resAll = db
          .prepare('UPDATE transactions SET category_key = ? WHERE merchant_key = ?')
          .run(b.categoryKey, tx.merchant_key);
        merchantUpdated = resAll.changes;
        db.prepare(
          'INSERT INTO merchant_rules (merchant_key, category_key) VALUES (?, ?) ' +
          'ON CONFLICT(merchant_key) DO UPDATE SET category_key = excluded.category_key'
        ).run(tx.merchant_key, b.categoryKey);
      }
    })();
    res.json({ ...getTxById(db, id), merchantUpdated });
  }));

  // POST /api/transactions/batch {ids[], categoryKey?, reimbursable?, projectId?}
  // -> {updated}. Applies ONLY to the given ids; never creates merchant rules.
  r.post('/batch', ah(async (req, res) => {
    const b = req.body ?? {};
    const ids = b.ids;
    if (!Array.isArray(ids) || ids.length === 0) throw badRequest('ids must be a non-empty array');
    for (const i of ids) {
      if (!Number.isInteger(i) || i <= 0) throw badRequest('ids must be positive integers');
    }
    if (b.categoryKey !== undefined && !categoryExists(db, b.categoryKey)) throw badRequest('unknown categoryKey');
    if (b.projectId !== undefined && b.projectId !== null) {
      const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(b.projectId);
      if (!p) throw badRequest('unknown projectId');
    }
    const updates = [];
    const setParams = [];
    if (b.categoryKey !== undefined) { updates.push('category_key = ?'); setParams.push(b.categoryKey); }
    if (b.reimbursable !== undefined) { updates.push('reimbursable = ?'); setParams.push(b.reimbursable ? 1 : 0); }
    if (b.projectId !== undefined) { updates.push('project_id = ?'); setParams.push(b.projectId); }
    if (!updates.length) throw badRequest('nothing to update');
    const placeholders = ids.map(() => '?').join(',');
    const result = db
      .prepare(`UPDATE transactions SET ${updates.join(', ')} WHERE id IN (${placeholders})`)
      .run(...setParams, ...ids);
    res.json({ updated: result.changes });
  }));

  r.get('/:id/refund-candidates', ah(async (req, res) => {
    res.json(refundCandidates(db, qint(req.params.id)));
  }));

  return r;
}

// Top-level per the API spec: GET /api/refund-links, POST /api/refund-links, PATCH /api/refund-links/:id, DELETE /api/refund-links/:id
export function refundLinksRoutes(db) {
  const r = Router();

  r.get('/', ah(async (_req, res) => {
    res.json(listRefundLinks(db));
  }));

  r.post('/', ah(async (req, res) => {
    const b = req.body ?? {};
    res.status(201).json(createRefundLink(db, b.refundTxId, b.originalTxId));
  }));

  r.patch('/:id', ah(async (req, res) => {
    const b = req.body ?? {};
    res.json(updateRefundLink(db, qint(req.params.id), qint(b.originalTxId, 'originalTxId')));
  }));

  r.delete('/:id', ah(async (req, res) => {
    res.json(deleteRefundLink(db, qint(req.params.id)));
  }));

  return r;
}
