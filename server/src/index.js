// index.js — Express server entry point. Export nothing; just run.
//
//   npm start          (from the repo root, or: node server/src/index.js)
//   PORT / DATA_DIR / PLAID_* come from the environment (.env supported).

import dotenv from 'dotenv';
dotenv.config(); // from the current working directory (repo root via `npm start`)
import { existsSync, readFileSync, statSync } from 'node:fs';
import https from 'node:https';
import { join } from 'node:path';

import express from 'express';
import cors from 'cors';

import { openDb, REPO_ROOT } from './db.js';
import { HttpError } from './logic.js';
import accountsRoutes from './routes/accounts.js';
import transactionsRoutes, { refundLinksRoutes } from './routes/transactions.js';
import budgetsRoutes from './routes/budgets.js';
import categoriesRoutes, { merchantRulesRoutes } from './routes/categories.js';
import projectsRoutes from './routes/projects.js';
import analysisRoutes from './routes/analysis.js';
import importRoutes from './routes/import.js';
import plaidRoutes from './routes/plaid.js';

// Also try the repo-root .env when started from server/ (dotenv won't
// override variables already set from the cwd file).
dotenv.config({ path: join(REPO_ROOT, '.env') });

const db = openDb();
const app = express();
const distIndex = join(REPO_ROOT, 'client', 'dist', 'index.html');

// Tiny morgan-less request logging + build version header.
app.use((req, res, next) => {
  try {
    if (existsSync(distIndex)) {
      res.setHeader('X-Build-Id', String(Math.floor(statSync(distIndex).mtimeMs)));
    }
  } catch { /* ignore */ }
  const t0 = Date.now();
  res.on('finish', () => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t0}ms`);
  });
  next();
});

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Disable browser caching for all dynamic API endpoints
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// --- API -------------------------------------------------------------------
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/accounts', accountsRoutes(db));
app.use('/api/transactions', transactionsRoutes(db));
app.use('/api/refund-links', refundLinksRoutes(db));
app.use('/api/budgets', budgetsRoutes(db));
app.use('/api/categories', categoriesRoutes(db));
app.use('/api/merchant-rules', merchantRulesRoutes(db));
app.use('/api/projects', projectsRoutes(db));
app.use('/api/analysis', analysisRoutes(db));
app.use('/api/import', importRoutes(db));
app.use('/api/plaid', plaidRoutes(db));

app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'not found' }));

// --- Frontend (served when the client has been built) -----------------------
const dist = join(REPO_ROOT, 'client', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { etag: true, index: false }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(join(dist, 'index.html'));
  });
}

// --- Error handling ----------------------------------------------------------
app.use((err, req, res, _next) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ ok: false, error: err.message || 'internal error' });
});

const PORT = Number(process.env.PORT || 3000);
const certKey = join(REPO_ROOT, 'certs', 'key.pem');
const certPem = join(REPO_ROOT, 'certs', 'cert.pem');
if (existsSync(certKey) && existsSync(certPem)) {
  https.createServer({ key: readFileSync(certKey), cert: readFileSync(certPem) }, app).listen(PORT, () => {
    console.log(`🔒 budgeting-app HTTPS server listening on https://localhost:${PORT} (data: ${process.env.DATA_DIR || join(REPO_ROOT, 'data')})`);
  });
} else {
  app.listen(PORT, () => {
    console.log(`budgeting-app server listening on http://localhost:${PORT} (data: ${process.env.DATA_DIR || join(REPO_ROOT, 'data')})`);
  });
}

