import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import { dateLabel, fmtCents } from '../lib/format.js';
import Dialog from '../components/Dialog.jsx';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../components/Icons.jsx';

export default function Settings() {
  const { categories, refreshAll, setTab, openDetail, refreshTick } = useApp();
  const [rules, setRules] = useState(null);
  const [rulesError, setRulesError] = useState('');
  const [refundLinks, setRefundLinks] = useState(null);
  const [linksError, setLinksError] = useState('');
  const [editingLink, setEditingLink] = useState(null);
  const [catDialog, setCatDialog] = useState(null);
  const [delCat, setDelCat] = useState(null);
  const [msg, setMsg] = useState('');

  const loadRulesAndLinks = useCallback(async () => {
    try {
      const [r, rl] = await Promise.all([
        endpoints.merchantRules(),
        endpoints.refundLinks(),
      ]);
      setRules(r);
      setRefundLinks(rl);
    } catch (e) {
      setRulesError(e.message);
      setLinksError(e.message);
    }
  }, []);

  useEffect(() => {
    loadRulesAndLinks();
  }, [loadRulesAndLinks, refreshTick]);

  async function deleteCategory(key) {
    setMsg('');
    try {
      await endpoints.deleteCategory(key);
      setDelCat(null);
      refreshAll();
    } catch (e) {
      setMsg(e.message);
    }
  }

  async function deleteRule(id) {
    setMsg('');
    try {
      await endpoints.deleteMerchantRule(id);
      setRules((r) => r.filter((x) => String(x.id) !== String(id)));
    } catch (e) {
      setMsg(e.message);
    }
  }

  async function unlinkRefundPair(id) {
    setMsg('');
    try {
      await endpoints.unlinkRefund(id);
      setRefundLinks((list) => (list || []).filter((x) => String(x.id) !== String(id)));
      refreshAll();
    } catch (e) {
      setMsg(e.message);
    }
  }

  const catList = categories || [];

  return (
    <div className="page">
      <div>
        <button className="text-action !text-xs mb-3" onClick={() => setTab('budgets')}>
          <ArrowLeftIcon className="w-3.5 h-3.5" />
          <span>Back to budgets</span>
        </button>
        <div className="page-head">
          <h2>Categories, rules &amp; refunds</h2>
          <button className="text-action" onClick={() => setCatDialog({ mode: 'add' })}>
            <PlusIcon className="w-3.5 h-3.5" />
            <span>Add category</span>
          </button>
        </div>
      </div>

      {msg && <div className="state-note error">{msg}</div>}

      <section className="card">
        <div className="card-head">
          <h3>Linked refunds</h3>
          <span className="font-mono-num text-xs font-bold text-[#6f746d]">
            {(refundLinks || []).length}
          </span>
        </div>
        <p className="muted small">
          Refund inflows paired with their original expense charges. Linked pairs offset each other and are excluded from budget &amp; spending totals.
        </p>
        {linksError && <div className="state-note error">{linksError}</div>}
        {refundLinks === null && !linksError && <div className="state-note">Loading linked refunds…</div>}
        {refundLinks && refundLinks.length === 0 && (
          <div className="state-note">No linked refund pairs.</div>
        )}
        {refundLinks && refundLinks.length > 0 && (
          <div className="flex flex-col divide-y divide-[#efeee8] mt-2">
            {refundLinks.map((pair) => (
              <div key={pair.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-3 flex-1 min-w-0">
                  {/* Refund inflow side */}
                  <button
                    type="button"
                    onClick={() => openDetail(pair.refundTx)}
                    className="text-left bg-[#f6faf7] hover:bg-[#edf5f0] border border-[#cde0d4] rounded-xl px-3 py-2 cursor-pointer transition-colors min-w-0"
                    title="Click to inspect refund inflow"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#18221b] truncate">
                        {pair.refundTx.merchant}
                      </span>
                      <span className="font-mono-num text-xs font-bold text-[#185d3b] shrink-0">
                        +{fmtCents(pair.refundTx.amountCents)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6f746d] mt-0.5 truncate">
                      Refund · {dateLabel(pair.refundTx.date)} · {pair.refundTx.institution}
                    </div>
                  </button>

                  <span className="text-[#6f746d] hidden sm:inline-flex items-center justify-center">
                    <ArrowRightIcon className="w-3.5 h-3.5" />
                  </span>

                  {/* Original expense side */}
                  <button
                    type="button"
                    onClick={() => openDetail(pair.originalTx)}
                    className="text-left bg-[#fafaf7] hover:bg-[#f2f2ec] border border-[#e6e5de] rounded-xl px-3 py-2 cursor-pointer transition-colors min-w-0"
                    title="Click to inspect original expense"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#18221b] truncate">
                        {pair.originalTx.merchant}
                      </span>
                      <span className="font-mono-num text-xs font-bold text-[#18221b] shrink-0">
                        -{fmtCents(pair.originalTx.amountCents)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6f746d] mt-0.5 truncate">
                      Original · {dateLabel(pair.originalTx.date)} · {pair.originalTx.institution}
                    </div>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  <button
                    className="icon-btn-bordered"
                    title="Change matched expense"
                    aria-label="Change matched expense"
                    onClick={() => setEditingLink(pair)}
                  >
                    <PencilIcon />
                  </button>
                  <button
                    className="icon-btn danger"
                    title="Unlink refund"
                    aria-label="Unlink refund"
                    onClick={() => unlinkRefundPair(pair.id)}
                  >
                    <TrashIcon />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Categories</h3>
          <span className="font-mono-num text-xs font-bold text-[#6f746d]">{catList.length}</span>
        </div>
        {catList.length === 0 && <div className="state-note">No categories.</div>}
        <div className="cat-settings-list">
          {catList.map((c) => (
            <div key={c.key} className="cat-settings-row">
              <span className="cat-emoji">{c.emoji || '•'}</span>
              <span className="cat-name">{c.label}</span>
              {!c.builtin && <span className="pill pill-link">custom</span>}
              <span className="spacer" />
              <button
                className="icon-btn-bordered"
                aria-label="Edit category"
                onClick={() => setCatDialog({ mode: 'edit', cat: c })}
              >
                <PencilIcon />
              </button>
              {!c.builtin && (
                <button
                  className="icon-btn danger"
                  aria-label="Delete category"
                  onClick={() => setDelCat(c)}
                >
                  <TrashIcon />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h3>Merchant rules</h3>
          <span className="font-mono-num text-xs font-bold text-[#6f746d]">{(rules || []).length}</span>
        </div>
        <p className="muted small">Automatically categorize merchants matching a keyword.</p>
        {rulesError && <div className="state-note error">{rulesError}</div>}
        {rules === null && !rulesError && <div className="state-note">Loading rules…</div>}
        {(rules || []).map((r) => (
          <div key={r.id} className="rule-row">
            <span className="rule-merchant">“{r.merchantKey || r.merchant || r.keyword}”</span>
            <span className="text-[#6f746d] inline-flex items-center">
              <ArrowRightIcon className="w-3.5 h-3.5" />
            </span>
            <span className="font-medium text-[#18221b]">{catLabelFor(catList, r.categoryKey)}</span>
            <span className="spacer" />
            <button
              className="icon-btn danger"
              aria-label="Delete rule"
              onClick={() => deleteRule(r.id)}
            >
              <TrashIcon />
            </button>
          </div>
        ))}
        <AddRuleForm
          categories={catList}
          onAdded={(rule) => setRules((r) => [...(r || []), rule])}
          onError={(m) => setMsg(m)}
        />
      </section>

      {editingLink && (
        <EditRefundLinkDialog
          pair={editingLink}
          onClose={() => setEditingLink(null)}
          onSaved={() => {
            setEditingLink(null);
            refreshAll();
            loadRulesAndLinks();
          }}
        />
      )}
      {catDialog && (
        <CategoryDialog
          mode={catDialog.mode}
          cat={catDialog.cat}
          onClose={() => setCatDialog(null)}
          onSaved={() => { setCatDialog(null); refreshAll(); }}
          onError={(m) => setMsg(m)}
        />
      )}
      {delCat && (
        <Dialog title="Delete category" onClose={() => setDelCat(null)}>
          <p>Delete category “{delCat.label}”? Existing transactions keep the old key as a label.</p>
          <div className="dialog-actions">
            <button className="btn btn-danger" onClick={() => deleteCategory(delCat.key)}>Yes, delete</button>
            <button className="btn" onClick={() => setDelCat(null)}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function EditRefundLinkDialog({ pair, onClose, onSaved }) {
  const [candidates, setCandidates] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await endpoints.refundCandidates(pair.refundTxId);
        if (alive) setCandidates(Array.isArray(list) ? list : []);
      } catch (e) {
        if (alive) setError(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [pair.refundTxId]);

  async function selectCandidate(originalTxId) {
    setSaving(true);
    setError('');
    try {
      await endpoints.updateRefundLink(pair.id, originalTxId);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function unlink() {
    setSaving(true);
    setError('');
    try {
      await endpoints.unlinkRefund(pair.id);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title="Edit linked refund" onClose={onClose} wide>
      {error && <div className="state-note error">{error}</div>}
      <div className="bg-[#f6faf7] border border-[#cde0d4] rounded-xl p-3 text-xs">
        <div className="text-[#6f746d] font-medium">Refund inflow</div>
        <div className="flex items-center justify-between mt-1">
          <span className="font-bold text-[#18221b] text-sm">{pair.refundTx.merchant}</span>
          <span className="font-mono-num font-bold text-[#185d3b] text-sm">
            +{fmtCents(pair.refundTx.amountCents)}
          </span>
        </div>
        <div className="text-[#6f746d] mt-0.5">
          {dateLabel(pair.refundTx.date)} · Currently linked to{' '}
          <strong>{pair.originalTx.merchant}</strong> ({dateLabel(pair.originalTx.date)}, -{fmtCents(pair.originalTx.amountCents)})
        </div>
      </div>

      <div>
        <div className="text-xs font-bold text-[#18221b] mb-2">
          Select a different original expense (-90 to +15 days, ±3%)
        </div>
        {loading && <div className="state-note">Loading candidate expenses…</div>}
        {!loading && candidates && candidates.length === 0 && (
          <div className="state-note">No other candidate expenses found (-90 to +15 days, ±3%).</div>
        )}
        {!loading && candidates && candidates.length > 0 && (
          <div className="flex flex-col gap-2">
            {candidates.map((c) => (
              <div key={c.id} className="tx-row border border-[#e6e5de] rounded-xl">
                <div className="tx-main">
                  <div className="tx-merchant">{c.merchant}</div>
                  <div className="tx-sub">{dateLabel(c.date)} · {c.accountName || c.institution}</div>
                </div>
                <div className="tx-amt out">-{fmtCents(c.amountCents)}</div>
                <button
                  className="btn btn-sm btn-primary"
                  disabled={saving}
                  onClick={() => selectCandidate(c.id)}
                >
                  Select
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="dialog-actions justify-between">
        <button className="btn btn-danger" disabled={saving} onClick={unlink}>
          Unlink refund pair
        </button>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}

function catLabelFor(catList, key) {
  const c = catList.find((x) => x.key === key);
  return c ? `${c.emoji ? c.emoji + ' ' : ''}${c.label}` : key || '—';
}

function CategoryDialog({ mode, cat, onClose, onSaved, onError }) {
  const isAdd = mode === 'add';
  const [key, setKey] = useState(isAdd ? '' : cat.key);
  const [label, setLabel] = useState(isAdd ? '' : cat.label);
  const [emoji, setEmoji] = useState(isAdd ? '' : (cat.emoji || ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function slugify(s) {
    return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
  }

  async function save() {
    if (!label.trim()) { setError('Label is required.'); return; }
    const finalKey = isAdd ? (key.trim() ? slugify(key) : slugify(label)) : cat.key;
    setSaving(true);
    setError('');
    try {
      if (isAdd) await endpoints.createCategory({ key: finalKey, label: label.trim(), emoji: emoji.trim() });
      else await endpoints.updateCategory(cat.key, { label: label.trim(), emoji: emoji.trim() });
      onSaved();
    } catch (e) {
      setError(e.message);
      onError('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title={isAdd ? 'Add category' : 'Edit category'} onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      <div className="form-grid">
        <label>
          Label
          <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label>
          Emoji (optional)
          <input type="text" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="e.g. 🛒" maxLength={4} />
        </label>
        {isAdd && (
          <label className="sm:col-span-2">
            Key (optional identifier, auto-generated if left blank)
            <input type="text" value={key} onChange={(e) => setKey(e.target.value)} placeholder="auto from label" />
          </label>
        )}
      </div>
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Dialog>
  );
}

function AddRuleForm({ categories, onAdded, onError }) {
  const [merchant, setMerchant] = useState('');
  const [categoryKey, setCategoryKey] = useState('');
  const [saving, setSaving] = useState(false);

  async function add() {
    if (!merchant.trim() || !categoryKey) { onError('Enter a merchant keyword and pick a category.'); return; }
    setSaving(true);
    onError('');
    try {
      const rule = await endpoints.createMerchantRule({ merchantKey: merchant.trim(), merchant: merchant.trim(), categoryKey });
      onAdded(rule);
      setMerchant('');
      setCategoryKey('');
    } catch (e) {
      onError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="add-rule">
      <input type="text" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Merchant keyword" />
      <select value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)}>
        <option value="">Category…</option>
        {(categories || []).map((c) => (
          <option key={c.key} value={c.key}>{c.emoji ? `${c.emoji} ` : ''}{c.label}</option>
        ))}
      </select>
      <button className="btn btn-primary btn-sm" disabled={saving} onClick={add}>{saving ? '…' : 'Add rule'}</button>
    </div>
  );
}
