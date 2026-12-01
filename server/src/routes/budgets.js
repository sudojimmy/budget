// routes/budgets.js — budget rows with cumulative rollover.
import { Router } from 'express';
import { ah, qint, notFound, badRequest } from './_util.js';
import { getBudgets, getBudgetHistory, categoryExists, todayLocal } from '../logic.js';

const PERIODS = ['monthly', 'annual'];

export default function budgetsRoutes(db) {
  const r = Router();

  // GET /api/budgets/history?categoryKey=...&isUnbudgeted=...&isIncome=...&endMonth=YYYY-MM&count=N
  r.get('/history', ah(async (req, res) => {
    const { categoryKey, isUnbudgeted, isIncome, endMonth, count, includeReimbursable, excludeFundMovements } = req.query;
    const targetMonth = endMonth || todayLocal().slice(0, 7);
    const n = parseInt(count, 10) || 6;
    res.json(getBudgetHistory(db, {
      categoryKey,
      isUnbudgeted: isUnbudgeted === 'true' || isUnbudgeted === true,
      isIncome: isIncome === 'true' || isIncome === true || categoryKey === 'income',
      endMonth: targetMonth,
      count: n,
      excludeReimbursable: includeReimbursable !== 'true' && includeReimbursable !== true,
      excludeFundMovements: excludeFundMovements !== 'false' && excludeFundMovements !== false,
    }));
  }));

  // GET /api/budgets?month=YYYY-MM (default: current month)
  r.get('/', ah(async (req, res) => {
    const month = req.query.month || todayLocal().slice(0, 7);
    res.json(getBudgets(db, month));
  }));

  r.post('/', ah(async (req, res) => {
    const { categoryKey, period, limitCents } = req.body ?? {};
    if (!categoryKey || !categoryExists(db, categoryKey)) throw badRequest('unknown categoryKey');
    if (!PERIODS.includes(period)) throw badRequest("period must be 'monthly' or 'annual'");
    if (!Number.isInteger(limitCents) || limitCents < 0) throw badRequest('limitCents must be a non-negative integer');
    // Upsert on the UNIQUE(category_key, period) constraint.
    db.prepare(
      'INSERT INTO budgets (category_key, period, limit_cents) VALUES (?, ?, ?) ' +
      'ON CONFLICT(category_key, period) DO UPDATE SET limit_cents = excluded.limit_cents'
    ).run(categoryKey, period, limitCents);
    const row = db.prepare('SELECT * FROM budgets WHERE category_key = ? AND period = ?').get(categoryKey, period);
    res.status(201).json(row);
  }));

  r.patch('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const row = db.prepare('SELECT * FROM budgets WHERE id = ?').get(id);
    if (!row) throw notFound('budget not found');
    const { limitCents } = req.body ?? {};
    if (limitCents === undefined) throw badRequest('nothing to update');
    if (!Number.isInteger(limitCents) || limitCents < 0) throw badRequest('limitCents must be a non-negative integer');
    db.prepare('UPDATE budgets SET limit_cents = ? WHERE id = ?').run(limitCents, id);
    res.json(db.prepare('SELECT * FROM budgets WHERE id = ?').get(id));
  }));

  r.delete('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const result = db.prepare('DELETE FROM budgets WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('budget not found');
    res.json({ ok: true });
  }));

  return r;
}
