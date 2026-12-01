// routes/projects.js — project CRUD.
import { Router } from 'express';
import { ah, qint, notFound, badRequest } from './_util.js';
import { categoryExists, isValidDate, todayLocal } from '../logic.js';

function shape(p) {
  return {
    id: p.id,
    name: p.name,
    date: p.date,
    emoji: p.emoji || '',
    budgetCategoryKey: p.budget_category_key || null,
    archived: !!p.archived,
  };
}

export default function projectsRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(db.prepare('SELECT * FROM projects ORDER BY date DESC, id DESC').all().map(shape));
  });

  r.post('/', ah(async (req, res) => {
    const { name, date, emoji, budgetCategoryKey } = req.body ?? {};
    if (!name || !String(name).trim()) throw badRequest('name is required');
    const d = date ?? todayLocal();
    if (!isValidDate(d)) throw badRequest('date must be YYYY-MM-DD');
    const em = emoji !== undefined && emoji !== null ? String(emoji).trim() : '';
    const bCat = budgetCategoryKey !== undefined && budgetCategoryKey !== null && String(budgetCategoryKey).trim() !== ''
      ? String(budgetCategoryKey).trim()
      : null;
    if (bCat && !categoryExists(db, bCat)) throw badRequest('unknown budgetCategoryKey');
    const result = db.prepare('INSERT INTO projects (name, date, emoji, budget_category_key, archived) VALUES (?, ?, ?, ?, 0)')
      .run(String(name).trim(), d, em, bCat);
    res.status(201).json(shape(db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(result.lastInsertRowid))));
  }));

  r.patch('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) throw notFound('project not found');
    const { name, date, emoji, budgetCategoryKey, archived } = req.body ?? {};
    const updates = [];
    const params = [];
    if (name !== undefined) {
      if (!String(name).trim()) throw badRequest('name cannot be empty');
      updates.push('name = ?'); params.push(String(name).trim());
    }
    if (date !== undefined) {
      if (!isValidDate(date)) throw badRequest('date must be YYYY-MM-DD');
      updates.push('date = ?'); params.push(date);
    }
    if (emoji !== undefined) {
      updates.push('emoji = ?'); params.push(emoji === null ? '' : String(emoji).trim());
    }
    if (budgetCategoryKey !== undefined) {
      const bCat = budgetCategoryKey !== null && String(budgetCategoryKey).trim() !== ''
        ? String(budgetCategoryKey).trim()
        : null;
      if (bCat && !categoryExists(db, bCat)) throw badRequest('unknown budgetCategoryKey');
      updates.push('budget_category_key = ?'); params.push(bCat);
    }
    if (archived !== undefined) { updates.push('archived = ?'); params.push(archived ? 1 : 0); }
    if (!updates.length) throw badRequest('nothing to update');
    params.push(id);
    db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    res.json(shape(db.prepare('SELECT * FROM projects WHERE id = ?').get(id)));
  }));

  r.delete('/:id', ah(async (req, res) => {
    const id = qint(req.params.id);
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!row) throw notFound('project not found');
    // Keep the transactions; just unlink them from the deleted project.
    db.transaction(() => {
      db.prepare('UPDATE transactions SET project_id = NULL WHERE project_id = ?').run(id);
      db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    })();
    res.json({ ok: true });
  }));

  return r;
}
