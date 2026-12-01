import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import { fmtCents, fmtSigned } from '../lib/format.js';
import TransactionList from '../components/TransactionList.jsx';
import FilterBar, { FilterAside } from '../components/FilterBar.jsx';

export default function Transactions() {
  const { txQuery, filters, refreshAll, categories, projects, setTab, refreshTick } = useApp();
  const [txs, setTxs] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [selected, setSelected] = useState(new Set());

  // batch bar state
  const [batchCategory, setBatchCategory] = useState('');
  const [batchReimb, setBatchReimb] = useState('');
  const [batchProject, setBatchProject] = useState('');
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchMsg, setBatchMsg] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      let list = await endpoints.transactions(txQuery);
      list = Array.isArray(list) ? list : [];
      const q = filters.merchant.trim().toLowerCase();
      if (q) {
        const catMap = new Map((categories || []).map((c) => [c.key, (c.label || '').toLowerCase()]));
        list = list.filter((t) => {
          const m = (t.merchant || '').toLowerCase();
          const c = catMap.get(t.categoryKey) || (t.categoryKey || '').toLowerCase();
          const a = `${t.institution || ''} ${t.accountName || ''}`.toLowerCase();
          return m.includes(q) || c.includes(q) || a.includes(q);
        });
      }
      list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      setTxs(list);
    } catch (e) {
      setError(e.message);
      setTxs(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [txQuery, filters.merchant, categories]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (refreshTick > 0) load(true); }, [refreshTick, load]);

  const toggleBatch = () => {
    setBatchMode((b) => !b);
    setSelected(new Set());
    setBatchMsg('');
  };

  const toggleSelect = (id) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const toggleAll = () => {
    if (!txs) return;
    setSelected((s) => {
      if (txs.every((t) => s.has(t.id))) return new Set();
      return new Set(txs.map((t) => t.id));
    });
  };

  async function applyBatch() {
    if (selected.size === 0) return;
    const body = { ids: [...selected] };
    if (batchCategory) body.categoryKey = batchCategory;
    if (batchReimb) body.reimbursable = batchReimb === 'yes';
    if (batchProject) body.projectId = batchProject === 'none' ? null : batchProject;
    if (Object.keys(body).length <= 1) {
      setBatchMsg('Pick at least one change to apply.');
      return;
    }
    setBatchSaving(true);
    setBatchMsg('');
    try {
      const res = await endpoints.batchTransactions(body);
      setBatchMsg(`Updated ${res.updated ?? selected.size} transaction(s).`);
      setSelected(new Set());
      refreshAll();
      load();
    } catch (e) {
      setBatchMsg(e.message);
    } finally {
      setBatchSaving(false);
    }
  }

  const { totalNetCents, totalExpenseCents, totalIncomeCents, hasBoth } = useMemo(() => {
    if (!txs || txs.length === 0) {
      return { totalNetCents: 0, totalExpenseCents: 0, totalIncomeCents: 0, hasBoth: false };
    }
    let net = 0;
    let exp = 0;
    let inc = 0;
    for (const t of txs) {
      const amt = Math.abs(t.amountCents || 0);
      if (t.kind === 'income') {
        inc += amt;
        net += amt;
      } else {
        exp += amt;
        net -= amt;
      }
    }
    return {
      totalNetCents: net,
      totalExpenseCents: exp,
      totalIncomeCents: inc,
      hasBoth: exp > 0 && inc > 0,
    };
  }, [txs]);

  return (
    <div className="page transactions-page">
      <div>
        <div className="kicker">Transactions</div>
        <div className="page-head">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2>{!loading && txs ? `${txs.length} transactions` : 'Transactions'}</h2>
            {!loading && txs && txs.length > 0 && (
              <span
                className="font-mono-num text-sm font-normal text-[#6f746d] shrink-0"
                title={
                  hasBoth
                    ? `Net total: ${fmtSigned(totalNetCents)} (Expenses: -${fmtCents(totalExpenseCents)} · Income: +${fmtCents(totalIncomeCents)})`
                    : `Total: ${fmtSigned(totalNetCents)}`
                }
              >
                · {fmtSigned(totalNetCents)}
              </span>
            )}
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <button
              className="text-action"
              onClick={() => setTab('settings')}
              title="View, edit, or unlink refund pairs"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              <span>Linked refunds</span>
            </button>
            <button className="text-action" onClick={toggleBatch}>
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M9 12l2 2 4-4" />
              </svg>
              <span>
                {batchMode ? `Done${selected.size ? ` (${selected.size})` : ''}` : 'Select'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_310px] xl:grid-cols-[minmax(0,1fr)_330px] gap-6 items-start">
        <div className="flex flex-col gap-4 w-full min-w-0">
          <FilterBar />

          <TransactionList
            transactions={txs}
            loading={loading}
            error={error}
            batchMode={batchMode}
            selected={selected}
            onToggleSelect={toggleSelect}
            onToggleAll={toggleAll}
          />
        </div>

        <FilterAside />
      </div>

      {batchMode && (
        <div className="batch-bar">
          <div className="batch-fields">
            <label>
              Category
              <select value={batchCategory} onChange={(e) => setBatchCategory(e.target.value)}>
                <option value="">— no change —</option>
                {(categories || []).map((c) => (
                  <option key={c.key} value={c.key}>{c.emoji ? `${c.emoji} ` : ''}{c.label}</option>
                ))}
              </select>
            </label>
            <label>
              Reimbursable
              <select value={batchReimb} onChange={(e) => setBatchReimb(e.target.value)}>
                <option value="">— no change —</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </label>
            <label>
              Project
              <select value={batchProject} onChange={(e) => setBatchProject(e.target.value)}>
                <option value="">— no change —</option>
                <option value="none">None</option>
                {(projects || []).filter((p) => !p.archived).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center justify-end gap-3">
            {batchMsg && <span className="text-xs font-medium text-[#185d3b]">{batchMsg}</span>}
            <button className="btn btn-primary" disabled={batchSaving || selected.size === 0} onClick={applyBatch}>
              {batchSaving ? 'Applying…' : `Apply to ${selected.size} selected`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
