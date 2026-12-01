// Minimal fetch wrapper around the /api contract.
const BASE = '/api';

function query(params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    qs.append(k, v);
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

let seenBuildId = null;

async function request(method, path, { body, params } = {}) {
  const res = await fetch(`${BASE}${path}${query(params)}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const buildId = res.headers.get('x-build-id');
  if (buildId) {
    if (seenBuildId && seenBuildId !== buildId) {
      window.location.reload();
    }
    seenBuildId = buildId;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const api = {
  get: (path, params) => request('GET', path, { params }),
  post: (path, body) => request('POST', path, { body: body ?? {} }),
  patch: (path, body) => request('PATCH', path, { body: body ?? {} }),
  del: (path) => request('DELETE', path),
};

export const endpoints = {
  accounts: () => api.get('/accounts'),
  account: (id) => api.get(`/accounts/${id}`),
  updateAccount: (id, body) => api.patch(`/accounts/${id}`, body),
  archiveAccount: (id) => api.post(`/accounts/${id}/archive`),
  unarchiveAccount: (id) => api.post(`/accounts/${id}/unarchive`),
  syncAccount: (id) => api.post(`/accounts/${id}/sync`),
  syncAccountDownloads: (id) => api.post(`/accounts/${id}/sync-downloads`),

  transactions: (params) => api.get('/transactions', params),
  transaction: (id) => api.get(`/transactions/${id}`),
  updateTransaction: (id, body) => api.patch(`/transactions/${id}`, body),
  batchTransactions: (body) => api.post('/transactions/batch', body),
  refundCandidates: (id) => api.get(`/transactions/${id}/refund-candidates`),
  refundLinks: () => api.get('/refund-links'),
  linkRefund: (refundTxId, originalTxId) => api.post('/refund-links', { refundTxId, originalTxId }),
  updateRefundLink: (linkId, originalTxId) => api.patch(`/refund-links/${linkId}`, { originalTxId }),
  unlinkRefund: (linkId) => api.del(`/refund-links/${linkId}`),

  budgets: (month) => api.get('/budgets', { month }),
  budgetHistory: (params) => api.get('/budgets/history', params),
  createBudget: (body) => api.post('/budgets', body),
  updateBudget: (id, body) => api.patch(`/budgets/${id}`, body),
  deleteBudget: (id) => api.del(`/budgets/${id}`),

  categories: () => api.get('/categories'),
  createCategory: (body) => api.post('/categories', body),
  updateCategory: (key, body) => api.patch(`/categories/${key}`, body),
  deleteCategory: (key) => api.del(`/categories/${key}`),

  merchantRules: () => api.get('/merchant-rules'),
  createMerchantRule: (body) => api.post('/merchant-rules', body),
  deleteMerchantRule: (id) => api.del(`/merchant-rules/${id}`),

  projects: () => api.get('/projects'),
  createProject: (body) => api.post('/projects', body),
  updateProject: (id, body) => api.patch(`/projects/${id}`, body),
  deleteProject: (id) => api.del(`/projects/${id}`),

  spendingAnalysis: (params) => api.get('/analysis/spending', params),
  trendAnalysis: (months) => api.get('/analysis/trend', { months }),

  importStatementCsv: (accountId, csvText, statementEndDate) =>
    api.post('/import/csv', { accountId, csvText, statementEndDate }),

  plaidStatus: () => api.get('/plaid/status'),
  plaidLinkToken: (body) => api.post('/plaid/link-token', body),
  plaidExchange: (publicToken) => api.post('/plaid/exchange', { publicToken }),
  plaidUpdateComplete: (itemId) => api.post('/plaid/update-complete', { itemId }),
  plaidRemoveItem: (id) => api.del(`/plaid/items/${id}`),
  plaidSync: () => api.post('/plaid/sync'),
};

