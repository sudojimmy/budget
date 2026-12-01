import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import { dateLabel, fmtCents, startOfYearISO, todayISO } from '../lib/format.js';
import Dialog from './Dialog.jsx';
import FILogo from './FILogo.jsx';

// Detail panel for one transaction: edit category (with option to apply to all
// past & future transactions from the same merchant), reimbursable, project, notes,
// tappable merchant name -> merchant filter, refund link/unlink on inflows.
export default function TransactionDetail() {
  const {
    detailTx: tx, closeDetail, setTab, setFilter,
    categories, projects, openDetail, refreshAll, clearNewTxId,
  } = useApp();

  const [categoryKey, setCategoryKey] = useState('');
  const [applyToMerchant, setApplyToMerchant] = useState(false);
  const [reimbursable, setReimbursable] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [candidates, setCandidates] = useState(null);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (tx) {
      if (tx.id && clearNewTxId) {
        clearNewTxId(tx.id);
      }
      setCategoryKey(tx.categoryKey || '');
      setApplyToMerchant(false);
      setReimbursable(!!tx.reimbursable);
      setProjectId(tx.projectId || '');
      setNotes(tx.notes || '');
      setSaveMsg('');
      setCandidates(null);
      setError('');
    }
  }, [tx]);

  if (!tx) return null;

  const isInflow = tx.kind === 'income';
  const amt = Math.abs(tx.amountCents || 0);
  const categoryChanged = categoryKey !== (tx.categoryKey || '');

  function handleCategoryChange(nextKey) {
    setCategoryKey(nextKey);
    if (nextKey && nextKey !== (tx.categoryKey || '')) {
      setApplyToMerchant(true);
    }
  }

  async function save(patch) {
    setSaving(true);
    setSaveMsg('');
    setError('');
    try {
      await endpoints.updateTransaction(tx.id, patch);
      setApplyToMerchant(false);
      refreshAll();
      closeDetail();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  }

  async function loadCandidates() {
    setCandidatesLoading(true);
    setError('');
    try {
      setCandidates(await endpoints.refundCandidates(tx.id));
    } catch (e) {
      setError(e.message);
    } finally {
      setCandidatesLoading(false);
    }
  }

  async function link(originalTxId) {
    setError('');
    try {
      if (tx.refundLinkId) {
        await endpoints.updateRefundLink(tx.refundLinkId, originalTxId);
      } else {
        await endpoints.linkRefund(tx.id, originalTxId);
      }
      setCandidates(null);
      refreshAll();
      closeDetail();
    } catch (e) {
      setError(e.message);
    }
  }

  async function unlink() {
    if (!tx.refundLinkId) return;
    setError('');
    try {
      await endpoints.unlinkRefund(tx.refundLinkId);
      refreshAll();
      closeDetail();
    } catch (e) {
      setError(e.message);
    }
  }

  function filterByMerchant() {
    setFilter({ merchant: tx.merchant || '' });
    closeDetail();
    setTab('transactions');
  }

  async function openLinked() {
    const otherId = tx.linkedTxId || tx.refundOfId;
    if (!otherId) return;
    setNavigating(true);
    setError('');
    try {
      const found = await endpoints.transaction(otherId);
      if (found) openDetail(found);
      else setError('Linked transaction not found.');
    } catch (e) {
      setError(e.message);
    } finally {
      setNavigating(false);
    }
  }

  return (
    <Dialog title="Transaction details" onClose={closeDetail} wide>
      <div className="detail-top">
        <div>
          <div className="detail-merchant">
            {tx.merchant || 'Unknown merchant'}
          </div>
          <div className="detail-sub font-mono-num flex items-center gap-1.5 mt-0.5">
            <FILogo name={tx.institution || tx.accountName} size={16} />
            <span>{dateLabel(tx.date)} · {tx.accountName || tx.institution || ''}{tx.lastFour ? ` ····${tx.lastFour}` : ''}</span>
          </div>
          {tx.merchant && (
            <button
              type="button"
              className="text-action !text-[11px] mt-1 inline-flex items-center gap-1"
              onClick={filterByMerchant}
              title="Search all transactions from this merchant in Transactions tab"
            >
              <span>Search in Transactions →</span>
            </button>
          )}
          <div className="flex gap-1.5 mt-2 flex-wrap">
            <span className={`pill ${isInflow ? 'pill-link' : ''}`}>
              {isInflow ? 'Inflow / Credit' : 'Expense'}
            </span>
            {tx.pending ? <span className="pill pill-pending">pending</span> : null}
          </div>
        </div>
        <div className={`detail-amt ${isInflow ? 'in' : 'out'}`}>
          {isInflow ? `+${fmtCents(amt)}` : `-${fmtCents(amt)}`}
        </div>
      </div>

      {(tx.refundOfId || tx.refundLinkId) && (
        <div className="detail-linked">
          <span>
            {isInflow
              ? 'This is a refund linked to an original expense.'
              : 'This expense is linked to a refund.'}
          </span>
          <button className="linklike" onClick={openLinked} disabled={navigating}>
            {navigating ? 'Loading…' : isInflow ? 'View original expense' : 'View refund'}
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            {isInflow && (
              <button className="btn btn-ghost btn-sm" onClick={loadCandidates} disabled={candidatesLoading}>
                {candidatesLoading ? 'Loading…' : 'Change match'}
              </button>
            )}
            <button className="btn btn-ghost btn-sm text-[#c43c29]" onClick={unlink}>
              Unlink
            </button>
          </div>
        </div>
      )}

      <div className="form-grid">
        <label>
          Category
          <select value={categoryKey} onChange={(e) => handleCategoryChange(e.target.value)}>
            <option value="">Uncategorized</option>
            {(categories || []).map((c) => (
              <option key={c.key} value={c.key}>
                {c.emoji ? `${c.emoji} ` : ''}{c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Project
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">None</option>
            {(projects || []).filter((p) => !p.archived).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>

        {tx.merchant && (
          <label
            className={`check-row sm:col-span-2 p-2.5 rounded-xl border transition-colors cursor-pointer ${
              applyToMerchant || categoryChanged
                ? 'bg-[#f1f8f4] border-[#c4e2d2]'
                : 'bg-[#f8f8f4] border-[#e6e5de]'
            }`}
          >
            <input
              type="checkbox"
              checked={applyToMerchant}
              onChange={(e) => setApplyToMerchant(e.target.checked)}
            />
            <span className="text-xs font-medium text-[#18221b]">
              Change category for all past &amp; future transactions from <strong>{tx.merchant}</strong>
            </span>
          </label>
        )}

        <label className="check-row">
          <input type="checkbox" checked={reimbursable} onChange={(e) => setReimbursable(e.target.checked)} />
          <span>Reimbursable (excluded from budget totals)</span>
        </label>
        <label>
          Notes
          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note" />
        </label>
      </div>

      {saveMsg && <div className="state-note ok">{saveMsg}</div>}
      {error && <div className="state-note error">{error}</div>}

      <div className="dialog-actions">
        {isInflow && !tx.refundLinkId && (
          <button className="btn" onClick={loadCandidates} disabled={candidatesLoading}>
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 14 4 9 9 4" />
              <path d="M20 20v-7a4 4 0 00-4-4H4" />
            </svg>
            <span>{candidatesLoading ? 'Loading…' : 'Link refund'}</span>
          </button>
        )}
        <button
          className="btn btn-primary"
          disabled={saving}
          onClick={() =>
            save({
              categoryKey: categoryKey || null,
              applyToMerchant: !!applyToMerchant,
              reimbursable,
              projectId: projectId || null,
              notes,
            })
          }
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>

      {candidates && (
        <div className="candidates">
          <h4>Candidate originals (-90 to +15 days, ±3%)</h4>
          {candidates.length === 0 && <div className="state-note">No candidate expenses found (-90 to +15 days, ±3%).</div>}
          {candidates.map((c) => (
            <div key={c.id} className="tx-row border border-[#e6e5de] rounded-xl">
              <div className="tx-main">
                <div className="tx-merchant">{c.merchant}</div>
                <div className="tx-sub">{dateLabel(c.date)} · {c.accountName || ''}</div>
              </div>
              <div className={`tx-amt ${c.kind === 'income' ? 'in' : 'out'}`}>{fmtCents(c.amountCents)}</div>
              <button className="btn btn-sm btn-primary" onClick={() => link(c.id)}>
                {tx.refundLinkId ? 'Switch to this' : 'Link'}
              </button>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
