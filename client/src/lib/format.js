// cents -> "$X,XXX.XX"
export function fmtCents(cents) {
  if (cents === null || cents === undefined) return '—';
  const neg = cents < 0;
  const v = (Math.abs(cents) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (neg ? '-' : '') + '$' + v;
}

// signed cents for flow lines: "-$12.00" for spend, "+$12.00" for inflow
export function fmtSigned(cents) {
  if (cents === null || cents === undefined) return '—';
  if (cents > 0) return `+${fmtCents(cents)}`;
  return fmtCents(cents);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO() {
  return toISO(new Date());
}

export function startOfMonthISO(dateISO) {
  const d = dateISO ? new Date(dateISO + 'T12:00:00') : new Date();
  return toISO(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function startOfYearISO() {
  const now = new Date();
  return toISO(new Date(now.getFullYear(), 0, 1));
}

export function daysAgoISO(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toISO(d);
}

// 'YYYY-MM' <-> helpers
export function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function currentMonthKey() {
  return monthKey(new Date());
}

export function addMonths(mk, n) {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return monthKey(d);
}

export function monthStartISO(mk) {
  return `${mk}-01`;
}

export function monthEndISO(mk) {
  const [y, m] = mk.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${mk}-${pad(last)}`;
}

export function monthLabel(mk) {
  const [y, m] = mk.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export function dateLabel(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function dateTimeLabel(dt) {
  if (!dt) return '';
  const normalized = String(dt).trim().replace(' ', 'T');
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateLabel(String(dt).slice(0, 10));
  const dStr = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const tStr = parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${dStr}, ${tStr}`;
}

export function dateRangeLabel(start, end) {
  if (start && end) return `${dateLabel(start)} – ${dateLabel(end)}`;
  return 'All time';
}
