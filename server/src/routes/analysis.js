// routes/analysis.js — spending breakdown + monthly trend.
import { Router } from 'express';
import { ah, qbool, qint } from './_util.js';
import { analysisSpending, analysisTrend } from '../logic.js';

export default function analysisRoutes(db) {
  const r = Router();

  // GET /api/analysis/spending?start=&end=&accountId=&institution=&categoryKey=
  //   &includeReimbursable=true&excludeFundMovements=true
  r.get('/spending', ah(async (req, res) => {
    const q = req.query;
    const opts = {
      start: q.start,
      end: q.end,
      institution: q.institution,
      categoryKey: q.categoryKey,
      includeReimbursable: qbool(q.includeReimbursable, true),
      excludeFundMovements: qbool(q.excludeFundMovements, true),
    };
    if (q.accountId !== undefined && q.accountId !== '') opts.accountId = qint(q.accountId, 'accountId');
    res.json(analysisSpending(db, opts));
  }));

  // GET /api/analysis/trend?months=12 -> [{month:'YYYY-MM', totalCents}]
  r.get('/trend', ah(async (req, res) => {
    res.json(analysisTrend(db, req.query.months ?? 12));
  }));

  return r;
}
