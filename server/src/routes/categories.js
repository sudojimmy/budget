// routes/categories.js — categories CRUD + merchant rules.
import { Router } from 'express';
import { ah, notFound, badRequest } from './_util.js';
import { categoryExists } from '../logic.js';
import { normalizeMerchant, BUILTIN_CATEGORIES } from '../db.js';

const KEY_RE = /^[a-z0-9_]{1,40}$/;

export default function categoriesRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(db.prepare('SELECT key, label, emoji, builtin FROM categories ORDER BY label').all()
      .map((c) => ({ key: c.key, label: c.label, emoji: c.emoji, builtin: !!c.builtin })));
  });

  r.post('/', ah(async (req, res) => {
    const { key, label, emoji = '' } = req.body ?? {};
    if (!key || !KEY_RE.test(key)) throw badRequest('key must match /^[a-z0-9_]{1,40}$/');
    if (!label || !String(label).trim()) throw badRequest('label is required');
    try {
      db.prepare('INSERT INTO categories (key, label, emoji, builtin) VALUES (?, ?, ?, 0)')
        .run(key, String(label).trim(), String(emoji ?? ''));
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw badRequest('category key already exists');
      throw e;
    }
    res.status(201).json({ key, label: String(label).trim(), emoji: String(emoji ?? ''), builtin: false });
  }));

  // PATCH /api/categories/:key — builtin categories cannot be renamed (key is
  // the identity); label/emoji are editable.
  r.patch('/:key', ah(async (req, res) => {
    const { key } = req.params;
    const row = db.prepare('SELECT * FROM categories WHERE key = ?').get(key);
    if (!row) throw notFound('category not found');
    const { label, emoji } = req.body ?? {};
    const updates = [];
    const params = [];
    if (label !== undefined) {
      if (!String(label).trim()) throw badRequest('label cannot be empty');
      updates.push('label = ?'); params.push(String(label).trim());
    }
    if (emoji !== undefined) { updates.push('emoji = ?'); params.push(String(emoji ?? '')); }
    if (!updates.length) throw badRequest('nothing to update');
    params.push(key);
    db.prepare(`UPDATE categories SET ${updates.join(', ')} WHERE key = ?`).run(...params);
    const updated = db.prepare('SELECT key, label, emoji, builtin FROM categories WHERE key = ?').get(key);
    res.json({ ...updated, builtin: !!updated.builtin });
  }));

  r.delete('/:key', ah(async (req, res) => {
    const { key } = req.params;
    const row = db.prepare('SELECT * FROM categories WHERE key = ?').get(key);
    if (!row) throw notFound('category not found');
    if (row.builtin) throw badRequest('builtin categories cannot be deleted');
    // Re-point transactions to 'other' so nothing is orphaned.
    db.transaction(() => {
      db.prepare("UPDATE transactions SET category_key = 'other' WHERE category_key = ?").run(key);
      db.prepare('DELETE FROM merchant_rules WHERE category_key = ?').run(key);
      db.prepare('DELETE FROM budgets WHERE category_key = ?').run(key);
      db.prepare('DELETE FROM categories WHERE key = ?').run(key);
    })();
    res.json({ ok: true });
  }));

  return r;
}

function listMerchantRules(db) {
  return db.prepare(
    `SELECT mr.id, mr.merchant_key AS merchantKey, mr.category_key AS categoryKey,
            c.label AS categoryLabel, c.emoji AS categoryEmoji
     FROM merchant_rules mr LEFT JOIN categories c ON c.key = mr.category_key
     ORDER BY mr.merchant_key`
  ).all();
}

function getMerchantRule(db, id) {
  return db.prepare('SELECT id, merchant_key AS merchantKey, category_key AS categoryKey FROM merchant_rules WHERE id = ?').get(id);
}

// Canonical top-level paths per the API spec: GET/POST /api/merchant-rules,
// DELETE /api/merchant-rules/:id
export function merchantRulesRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(listMerchantRules(db));
  });

  r.post('/', ah(async (req, res) => {
    const rawKey = req.body?.merchantKey ?? req.body?.merchant ?? req.body?.keyword;
    const { categoryKey } = req.body ?? {};
    if (!rawKey || !String(rawKey).trim()) throw badRequest('merchantKey is required');
    if (!categoryExists(db, categoryKey)) throw badRequest('unknown categoryKey');
    const normalized = normalizeMerchant(rawKey);
    db.prepare('INSERT INTO merchant_rules (merchant_key, category_key) VALUES (?, ?) ON CONFLICT(merchant_key) DO UPDATE SET category_key = excluded.category_key')
      .run(normalized, categoryKey);
    res.status(201).json(getMerchantRule(db, db.prepare('SELECT id FROM merchant_rules WHERE merchant_key = ?').get(normalized).id));
  }));

  r.delete('/:id', ah(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw badRequest('invalid id');
    const result = db.prepare('DELETE FROM merchant_rules WHERE id = ?').run(id);
    if (result.changes === 0) throw notFound('merchant rule not found');
    res.json({ ok: true });
  }));

  return r;
}
