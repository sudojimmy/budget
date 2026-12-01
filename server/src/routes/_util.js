// routes/_util.js — tiny shared helpers for route modules.
import { badRequest, notFound, HttpError } from '../logic.js';

export { HttpError, badRequest, notFound };

// Wrap an async route handler so rejections reach the error middleware.
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Parse a query param as boolean. undefined -> default.
export function qbool(v, dflt = true) {
  if (v === undefined || v === null || v === '') return dflt;
  const s = String(v).toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'off'].includes(s)) return false;
  throw badRequest(`invalid boolean value: ${v}`);
}

// Parse a path/query value as a positive integer id.
export function qint(v, name = 'id') {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`invalid ${name}`);
  return n;
}
