import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { usePlaidLink } from 'react-plaid-link';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import { dateLabel, dateTimeLabel, fmtCents } from '../lib/format.js';
import Dialog from '../components/Dialog.jsx';
import FILogo from '../components/FILogo.jsx';
import TransactionList from '../components/TransactionList.jsx';
import AccountCharts from '../components/AccountCharts.jsx';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BankIcon,
  ChevronRightIcon,
  CloseIcon,
  CreditCardIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  RefreshIcon,
} from '../components/Icons.jsx';

// Accounts tab: list + detail page (Spending YTD strip for credit, CSV import for manual,
// archive with double-confirm), Plaid connect + sync.
export default function Accounts() {
  const { accounts, refreshAll } = useApp();
  const [selectedId, setSelectedId] = useState(null);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const selected = (accounts || []).find((a) => String(a.id) === String(selectedId));

  function handleSelect(id) {
    setSelectedId((prev) => (String(prev) === String(id) ? null : id));
  }

  if (selected && !isDesktop) {
    return (
      <div className="page">
        <AccountDetail
          account={selected}
          onBack={() => setSelectedId(null)}
          onChanged={refreshAll}
        />
      </div>
    );
  }

  return (
    <div
      className={
        selected && isDesktop
          ? 'budget-side-open flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_420px] lg:grid-cols-[minmax(0,1fr)_460px] gap-6 items-start'
          : 'page'
      }
    >
      <div className="page w-full min-w-0">
        <div>
          <div className="kicker">Accounts</div>
          <div className="page-head">
            <h2>Your accounts</h2>
          </div>
        </div>
        <AccountList
          accounts={accounts}
          selectedId={selectedId}
          onSelect={handleSelect}
          onChanged={refreshAll}
        />
        <PlaidConnect />
      </div>

      {selected && isDesktop && (
        <aside className="flex flex-col sticky top-8 w-full bg-white border border-[#e6e5de] rounded-2xl shadow-sm overflow-hidden max-h-[calc(100vh-7rem)]">
          <AccountDetail
            account={selected}
            onBack={() => setSelectedId(null)}
            onChanged={refreshAll}
            isSidePanel
          />
        </aside>
      )}
    </div>
  );
}

function AccountList({ accounts, selectedId, onSelect, onChanged }) {
  const { addNewTxIds } = useApp();
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncError, setSyncError] = useState('');

  if (accounts === null) return <div className="state-note">Loading accounts…</div>;
  const visible = (accounts || [])
    .filter((a) => !a.archived)
    .slice()
    .sort((a, b) => {
      const instA = (a.institution || a.name || '').toLowerCase();
      const instB = (b.institution || b.name || '').toLowerCase();
      const cmp = instA.localeCompare(instB);
      if (cmp !== 0) return cmp;
      return (a.name || '').localeCompare(b.name || '');
    });

  const enabledAccounts = visible.filter((a) => !a.disabled);
  const disabledAccounts = visible.filter((a) => a.disabled);

  async function syncAll() {
    setSyncing(true);
    setSyncMsg('');
    setSyncError('');
    try {
      const res = await endpoints.plaidSync();
      if (res.addedIds?.length) {
        addNewTxIds(res.addedIds);
      }
      if (!res.ok || res.error) {
        setSyncError(res.error || 'Sync failed for one or more institutions.');
        if (res.added != null && res.added > 0) {
          setSyncMsg(`Partially completed: ${res.added} new transaction(s) added before encountering issues.`);
        }
      } else {
        setSyncMsg(`Sync complete${res.added != null ? ` — ${res.added} new transaction(s)` : ''}.`);
      }
      onChanged();
    } catch (e) {
      setSyncError(`Sync failed: ${e.message}`);
    } finally {
      setSyncing(false);
    }
  }

  const hasPlaid = enabledAccounts.some((a) => !a.isManual);
  const cashTotal = enabledAccounts
    .filter((a) => a.kind !== 'credit')
    .reduce((s, a) => s + (a.balanceCents || 0), 0);
  const creditOwing = enabledAccounts
    .filter((a) => a.kind === 'credit')
    .reduce((s, a) => s + Math.abs(a.balanceCents || 0), 0);

  function renderAccountRow(a) {
    const isCredit = a.kind === 'credit';
    const utilPct = isCredit && a.limitCents > 0
      ? Math.min(100, Math.round((Math.abs(a.balanceCents || 0) / a.limitCents) * 100))
      : null;
    const isSelected = String(a.id) === String(selectedId);
    return (
      <button
        key={a.id}
        className={`acct-row ${a.disabled ? 'opacity-70 !bg-[#fafaf7]' : ''} ${isSelected ? '!bg-[#f1f6f3] !border-[#185d3b]/40' : ''}`}
        onClick={() => onSelect(a.id)}
      >
        <FILogo name={a.institution || a.name} type={a.kind} size={40} />
        <div className="acct-main">
          <div className="acct-name flex-wrap">
            <span>{a.name}</span>
            {a.disabled && (
              <span className="pill pill-pending flex items-center gap-1">
                <EyeOffIcon className="w-3 h-3 text-[#c43c29]" />
                <span>disabled</span>
              </span>
            )}
            {a.isManual ? (
              <span className="pill pill-manual">CSV import</span>
            ) : (
              <span className="pill pill-link">Plaid</span>
            )}
            {a.archived && <span className="pill">archived</span>}
          </div>
          <div className="acct-sub font-mono-num">
            {a.institution && !(a.name || '').toLowerCase().includes(a.institution.split(' ')[0].toLowerCase()) ? (
              <span>{a.institution}</span>
            ) : null}
            {a.lastFour ? <span>····{a.lastFour}</span> : null}
            {a.lastSyncAt && <span>{a.lastFour ? '· ' : ''}Synced {dateLabel(a.lastSyncAt.slice(0, 10))}</span>}
          </div>
          {utilPct !== null && (
            <div className="mt-2 max-w-xs">
              <div className="h-1.5 bg-[#efefea] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${utilPct > 75 ? 'bg-[#c43c29]' : 'bg-[#185d3b]'}`}
                  style={{ width: `${utilPct}%` }}
                />
              </div>
            </div>
          )}
          {a.syncError ? (
            <div className="state-note error !py-1 !px-2 !text-xs mt-1.5 leading-tight text-left">
              <strong>Sync error:</strong> {a.syncError}
            </div>
          ) : !a.isManual && !a.plaidLinked ? (
            <div className="state-note error !py-1 !px-2 !text-xs mt-1.5 leading-tight text-left">
              <strong>Not connected:</strong> No Plaid item linked — connect institution below to sync.
            </div>
          ) : a.stale && !a.isManual ? (
            <div className="stale-banner">Sync may be out of date — try &quot;Sync now&quot;.</div>
          ) : null}
        </div>
        <div className="acct-bal">
          <div className={`acct-amt ${(a.balanceCents || 0) < 0 ? 'out' : ''}`}>
            {isCredit ? fmtCents(Math.abs(a.balanceCents || 0)) : fmtCents(a.balanceCents)}
          </div>
          {isCredit && a.limitCents ? (
            <div className="muted small font-mono-num">/ {fmtCents(a.limitCents)}</div>
          ) : (
            <div className="muted small capitalize">{a.kind}</div>
          )}
        </div>
        <span className="tx-chevron">
          <ChevronRightIcon className="w-4 h-4" />
        </span>
      </button>
    );
  }

  return (
    <>
      {enabledAccounts.length > 0 && (
        <div className="bg-[#17211a] text-white rounded-2xl p-5 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Net position</div>
              <div className="text-xs text-[#9aa49c] mt-0.5">Cash & savings minus credit cards owing</div>
            </div>
            <div className="font-mono-num text-2xl font-bold tracking-tight text-white">
              {fmtCents(cashTotal - creditOwing)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-4 pt-4 border-t border-white/10">
            <div>
              <div className="text-[11px] text-[#9aa49c]">Cash & savings</div>
              <div className="font-mono-num text-xs font-bold text-[#34d399] mt-0.5">{fmtCents(cashTotal)}</div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-[#9aa49c]">Credit cards owing</div>
              <div className="font-mono-num text-xs font-bold text-white mt-0.5">{fmtCents(creditOwing)}</div>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between px-0.5">
        <span className="text-[15px] font-semibold text-[#18221b]">
          Connected accounts ({enabledAccounts.length})
        </span>
        {hasPlaid && (
          <button className="text-action !text-xs" disabled={syncing} onClick={syncAll}>
            <RefreshIcon className="w-3.5 h-3.5" />
            <span>{syncing ? 'Syncing all…' : 'Sync all institutions'}</span>
          </button>
        )}
      </div>
      {syncError && (
        <div className="state-note error flex items-start gap-2">
          <span className="font-semibold shrink-0">Sync issue:</span>
          <span>{syncError}</span>
        </div>
      )}
      {syncMsg && <div className="state-note ok">{syncMsg}</div>}
      {enabledAccounts.length === 0 ? (
        <div className="state-note">No active accounts.</div>
      ) : (
        <div className="acct-list">
          {enabledAccounts.map(renderAccountRow)}
        </div>
      )}

      {disabledAccounts.length > 0 && (
        <div className="flex flex-col gap-2.5 mt-5 pt-5 border-t border-[#e6e5de]">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <EyeOffIcon className="w-4 h-4 text-[#8d918b]" />
              <span className="text-[14px] font-semibold text-[#6f746d]">
                Disabled accounts ({disabledAccounts.length})
              </span>
            </div>
            <span className="text-xs text-[#8d918b]">Transactions & balance excluded</span>
          </div>
          <div className="acct-list">
            {disabledAccounts.map(renderAccountRow)}
          </div>
        </div>
      )}
    </>
  );
}

function AccountDetail({ account, onBack, onChanged, isSidePanel = false }) {
  const { setTab, refreshTick, addNewTxIds, categories } = useApp();
  const [detail, setDetail] = useState(account);
  const [txs, setTxs] = useState(null);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncingDownloads, setSyncingDownloads] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [syncError, setSyncError] = useState('');
  const [editing, setEditing] = useState(false);
  const [showCsv, setShowCsv] = useState(false);
  const [confirmStage, setConfirmStage] = useState(0); // double-confirm for archive
  const [actionMsg, setActionMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [acctRes, txsRes] = await Promise.all([
        endpoints.account(account.id),
        endpoints.transactions({
          accountId: account.id,
          start: '2000-01-01',
          end: '2099-12-31',
          excludeFundMovements: 'false',
          hideRefunded: 'false',
        }),
      ]);
      setDetail(acctRes);
      const list = Array.isArray(txsRes) ? txsRes : [];
      list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      setTxs(list);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [account.id]);

  useEffect(() => {
    setConfirmStage(0);
    setSyncMsg('');
    setSyncError('');
    setActionMsg('');
    setShowCsv(false);
    setSelectedMonth(null);
    setSelectedCategory(null);
    load();
  }, [load]);

  useEffect(() => {
    if (refreshTick > 0) {
      load();
    }
  }, [refreshTick, load]);

  const filteredTxs = useMemo(() => {
    if (!txs) return null;
    if (!selectedMonth && !selectedCategory) return txs;
    return txs.filter((t) => {
      // Exclude linked refunds when filtering by chart selection so list matches chart data
      if (t.refundLinkId) return false;
      if (selectedMonth && !(t.date || '').startsWith(selectedMonth)) return false;
      if (selectedCategory && t.categoryKey !== selectedCategory) return false;
      return true;
    });
  }, [txs, selectedMonth, selectedCategory]);

  async function syncNow() {
    setSyncing(true);
    setSyncMsg('');
    setSyncError('');
    try {
      const res = await endpoints.syncAccount(account.id);
      if (res.addedIds?.length) {
        addNewTxIds(res.addedIds);
      }
      if (!res.ok || res.error) {
        setSyncError(res.error || 'Account sync failed.');
      } else {
        setSyncMsg(`Sync complete${res.added != null ? ` — ${res.added} new transaction(s)` : ''}.`);
      }
      await load();
      onChanged();
    } catch (e) {
      setSyncError(`Sync failed: ${e.message}`);
    } finally {
      setSyncing(false);
    }
  }

  async function syncFromDownloads() {
    setSyncingDownloads(true);
    setSyncMsg('');
    setSyncError('');
    try {
      const res = await endpoints.syncAccountDownloads(account.id);
      if (res.addedIds?.length) {
        addNewTxIds(res.addedIds);
      }
      if (!res.ok) {
        setSyncError(res.error || 'Sync from Downloads failed.');
      } else {
        setSyncMsg(res.message || `Sync complete: imported ${res.imported ?? 0}, skipped ${res.skipped ?? 0}.`);
      }
      await load();
      onChanged();
    } catch (e) {
      setSyncError(`Sync failed: ${e.message}`);
    } finally {
      setSyncingDownloads(false);
    }
  }

  async function toggleArchive() {
    setActionMsg('');
    try {
      if (detail.archived) await endpoints.unarchiveAccount(account.id);
      else await endpoints.archiveAccount(account.id);
      setConfirmStage(0);
      onChanged();
      onBack();
    } catch (e) {
      setActionMsg(e.message);
    }
  }

  async function toggleDisabled() {
    setActionMsg('');
    const next = !detail.disabled;
    try {
      await endpoints.updateAccount(account.id, { disabled: next });
      setDetail((d) => ({ ...d, disabled: next }));
      onChanged();
    } catch (e) {
      setActionMsg(`Failed to update account: ${e.message}`);
    }
  }

  const isCredit = detail.kind === 'credit';

  if (isSidePanel) {
    return (
      <>
        <div className="px-5 pt-4 pb-3 border-b border-[#efeee8] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <FILogo name={detail.institution || detail.name} type={detail.kind} size={36} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="m-0 text-base font-semibold text-[#18221b] truncate">{detail.name}</h3>
                {detail.disabled && (
                  <span className="pill pill-pending flex items-center gap-1">
                    <EyeOffIcon className="w-3 h-3 text-[#c43c29]" />
                    <span>disabled</span>
                  </span>
                )}
                {detail.isManual ? (
                  <span className="pill pill-manual">CSV import</span>
                ) : (
                  <span className="pill pill-link">Plaid</span>
                )}
              </div>
              <div className="muted flex items-center gap-1.5 mt-1 font-mono-num text-[11px] flex-wrap">
                {detail.institution && !(detail.name || '').toLowerCase().includes(detail.institution.split(' ')[0].toLowerCase()) ? (
                  <span>{detail.institution}</span>
                ) : null}
                {detail.lastFour ? <span>····{detail.lastFour}</span> : null}
                {detail.lastSyncAt && <span>{detail.lastFour ? '· ' : ''}Synced {dateTimeLabel(detail.lastSyncAt)}</span>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              className={`icon-btn-bordered ${detail.disabled ? '!text-[#c43c29] !border-[#c43c29]/30 !bg-[#fbf2ef]' : ''}`}
              onClick={toggleDisabled}
              title={detail.disabled ? 'Enable account (transactions currently excluded)' : 'Disable account (exclude transactions from budgets & spending)'}
              aria-label={detail.disabled ? 'Enable account' : 'Disable account'}
            >
              {detail.disabled ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
            </button>
            <button
              className="icon-btn-bordered"
              onClick={() => setEditing(true)}
              title="Edit account"
              aria-label="Edit account"
            >
              <PencilIcon />
            </button>
            <button
              className="icon-btn"
              onClick={onBack}
              title="Close panel"
              aria-label="Close panel"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        {/* Summary & Controls Strip */}
        <div className="px-5 py-3 bg-[#fafaf7] border-b border-[#efeee8] flex flex-col gap-2.5 text-xs">
          {detail.disabled && (
            <div className="state-note !py-2 !px-3 !text-xs bg-[#fbf2ef] border-[#f0c8c0] text-[#8e291b] flex items-center gap-2">
              <EyeOffIcon className="w-4 h-4 shrink-0 text-[#c43c29]" />
              <span><strong>Account disabled:</strong> Transactions from this account are excluded from history, budgets, and spending calculations.</span>
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <div>
              <div className="text-[11px] text-[#6f746d]">{isCredit ? 'Balance Owing' : 'Balance'}</div>
              <div className="font-mono-num font-bold text-sm text-[#18221b] mt-0.5">
                {isCredit ? fmtCents(Math.abs(detail.balanceCents || 0)) : fmtCents(detail.balanceCents)}
              </div>
            </div>
            {isCredit && detail.limitCents ? (
              <div>
                <div className="text-[11px] text-[#6f746d]">Available</div>
                <div className="font-mono-num font-bold text-sm text-[#185d3b] mt-0.5">
                  {fmtCents(Math.max(0, detail.limitCents - Math.abs(detail.balanceCents || 0)))}
                </div>
              </div>
            ) : null}
            {isCredit && detail.spendingYtdCents != null ? (
              <div>
                <div className="text-[11px] text-[#6f746d]">Net YTD Spend</div>
                <div className="font-mono-num font-bold text-sm text-[#18221b] mt-0.5">
                  {fmtCents(detail.spendingYtdCents)}
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[#ecebe4]">
            <div className="flex items-center gap-1.5 flex-wrap">
              {!detail.isManual && (
                <>
                  <button className="btn btn-sm btn-primary" disabled={syncing} onClick={syncNow}>
                    <RefreshIcon className="w-3 h-3" />
                    <span>{syncing ? 'Syncing…' : 'Sync now'}</span>
                  </button>
                  <AccountReauthButton
                    accountId={detail.id}
                    onDone={async (m, isErr) => {
                      if (isErr) { setSyncError(m); setSyncMsg(''); }
                      else { setSyncMsg(m); setSyncError(''); }
                      await load();
                      onChanged();
                    }}
                  />
                </>
              )}
              {detail.isManual && (
                <>
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={syncingDownloads}
                    onClick={syncFromDownloads}
                    title="Scan ~/Downloads for statement CSVs and import with deduplication"
                  >
                    <DownloadIcon className="w-3 h-3" />
                    <span>{syncingDownloads ? 'Syncing…' : 'Sync from Downloads'}</span>
                  </button>
                  <button className="btn btn-sm" onClick={() => setShowCsv((v) => !v)}>
                    {showCsv ? 'Hide manual CSV' : 'Manual CSV'}
                  </button>
                </>
              )}
              {confirmStage === 0 ? (
                <button className="btn btn-sm btn-danger" onClick={() => setConfirmStage(1)}>
                  {detail.archived ? 'Unarchive' : 'Archive'}
                </button>
              ) : (
                <>
                  <button className="btn btn-sm btn-danger" onClick={toggleArchive}>Confirm</button>
                  <button className="btn btn-sm" onClick={() => setConfirmStage(0)}>Cancel</button>
                </>
              )}
            </div>
            {detail.institution && (
              <button
                className="text-action !text-xs shrink-0"
                onClick={() => setTab('transactions', { institution: detail.institution })}
              >
                <span>Open in Transactions</span>
                <ArrowRightIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {(syncError || detail.syncError || (!detail.isManual && !detail.plaidLinked)) && (
            <div className="state-note error !py-2 !px-3 !text-xs flex items-start gap-1.5">
              <span className="font-semibold shrink-0">Sync issue:</span>
              <span>
                {syncError ||
                  detail.syncError ||
                  `No Plaid connection linked for ${detail.institution || detail.name}. Scroll down to the Plaid section and click "+ Connect New Institution" to link it.`}
              </span>
            </div>
          )}
          {syncMsg && <div className="state-note ok !py-2 !px-3 !text-xs">{syncMsg}</div>}
          {actionMsg && <div className="state-note error !py-2 !px-3 !text-xs">{actionMsg}</div>}
          {showCsv && detail.isManual && (
            <div className="pt-1">
              <CsvImport
                accountId={detail.id}
                onSyncDone={async () => {
                  await load();
                  onChanged();
                }}
              />
            </div>
          )}
        </div>

        {/* Charts Section */}
        {!detail.disabled && txs && txs.length > 0 && (
          <AccountCharts
            transactions={txs}
            categories={categories}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            compact
          />
        )}

        {/* Account Transactions Header + Scrollable List */}
        <div className="px-5 py-2 border-b border-[#efeee8] flex items-center justify-between text-xs text-[#6f746d]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#18221b]">Account transactions</span>
            {(selectedMonth || selectedCategory) && (
              <button
                onClick={() => { setSelectedMonth(null); setSelectedCategory(null); }}
                className="text-[11px] text-[#185d3b] hover:underline font-medium cursor-pointer"
              >
                Clear filter
              </button>
            )}
          </div>
          <span className="font-mono-num">
            {filteredTxs && txs && (selectedMonth || selectedCategory)
              ? `${filteredTxs.length} of ${txs.length} total`
              : txs
              ? `${txs.length} total`
              : ''}
          </span>
        </div>
        <div className="p-3 overflow-y-auto flex-1">
          {error ? (
            <div className="state-note error">{error}</div>
          ) : (
            <TransactionList transactions={filteredTxs || txs} loading={loading} compact />
          )}
        </div>

        {editing && (
          <EditAccountDialog
            account={detail}
            onClose={() => setEditing(false)}
            onSaved={async () => { setEditing(false); await load(); onChanged(); }}
          />
        )}
      </>
    );
  }

  if (loading) return <div className="page"><div className="state-note">Loading account…</div></div>;
  if (error) return <div className="page"><button className="btn" onClick={onBack}>← Back</button><div className="state-note error">{error}</div></div>;

  return (
    <div className="page">
      <div className="flex items-center justify-between gap-2">
        <button className="text-action !text-xs" onClick={onBack}>
          <ArrowLeftIcon className="w-3.5 h-3.5" />
          <span>Back to accounts</span>
        </button>
        {detail.institution && (
          <button
            className="text-action !text-xs"
            onClick={() => setTab('transactions', { institution: detail.institution })}
          >
            <span>View {detail.institution} transactions</span>
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {detail.disabled && (
        <div className="state-note !py-2.5 !px-3.5 text-xs bg-[#fbf2ef] border-[#f0c8c0] text-[#8e291b] flex items-center gap-2">
          <EyeOffIcon className="w-4 h-4 shrink-0 text-[#c43c29]" />
          <span><strong>Account disabled:</strong> Transactions from this account are excluded from history, budgets, and spending calculations.</span>
        </div>
      )}

      {isCredit && detail.spendingYtdCents != null && (
        <div className="spending-strip">
          <div>
            <div className="text-sm font-semibold text-white">Net spending YTD (Jan 1 – Today)</div>
            <div className="text-xs text-[#9aa49c] mt-0.5">Charges minus refunds (excludes card payments & pending)</div>
          </div>
          <strong>{fmtCents(detail.spendingYtdCents)}</strong>
        </div>
      )}

      <div className="card">
        <div className="acct-detail-head">
          <div className="flex items-center gap-3">
            <FILogo name={detail.institution || detail.name} type={detail.kind} size={40} />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="m-0">{detail.name}</h3>
                {detail.disabled && (
                  <span className="pill pill-pending flex items-center gap-1">
                    <EyeOffIcon className="w-3 h-3 text-[#c43c29]" />
                    <span>disabled</span>
                  </span>
                )}
              </div>
              <div className="muted flex items-center gap-2 mt-1 font-mono-num text-xs flex-wrap">
                {detail.institution && !(detail.name || '').toLowerCase().includes(detail.institution.split(' ')[0].toLowerCase()) ? (
                  <span>{detail.institution}</span>
                ) : null}
                {detail.lastFour ? <span>····{detail.lastFour}</span> : null}
                {detail.lastSyncAt && <span>· Synced {dateTimeLabel(detail.lastSyncAt)}</span>}
                {detail.isManual ? (
                  <span className="pill pill-manual">CSV import</span>
                ) : (
                  <span className="pill pill-link">Plaid</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              className={`icon-btn-bordered ${detail.disabled ? '!text-[#c43c29] !border-[#c43c29]/30 !bg-[#fbf2ef]' : ''}`}
              onClick={toggleDisabled}
              title={detail.disabled ? 'Enable account (transactions currently excluded)' : 'Disable account (exclude transactions from budgets & spending)'}
              aria-label={detail.disabled ? 'Enable account' : 'Disable account'}
            >
              {detail.disabled ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
            </button>
            <button className="icon-btn-bordered" onClick={() => setEditing(true)} title="Edit account" aria-label="Edit account">
              <PencilIcon />
            </button>
          </div>
        </div>
        <div className="acct-detail-nums">
          <div>
            <div className="muted small">{isCredit ? 'Current Balance Owing' : 'Current Balance'}</div>
            <div className="big-num">{isCredit ? fmtCents(Math.abs(detail.balanceCents || 0)) : fmtCents(detail.balanceCents)}</div>
          </div>
          {isCredit && detail.limitCents ? (
            <div>
              <div className="muted small">Credit Limit</div>
              <div className="big-num">{fmtCents(detail.limitCents)}</div>
            </div>
          ) : null}
          {isCredit && detail.limitCents ? (
            <div>
              <div className="muted small">Available Credit</div>
              <div className="big-num text-[#185d3b]">{fmtCents(Math.max(0, detail.limitCents - Math.abs(detail.balanceCents || 0)))}</div>
            </div>
          ) : null}
        </div>
      </div>

      {!detail.isManual ? (
        <div className="page-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={syncing} onClick={syncNow}>
            <RefreshIcon className="w-3.5 h-3.5" />
            <span>{syncing ? 'Syncing…' : 'Sync now'}</span>
          </button>
          <AccountReauthButton
            accountId={detail.id}
            onDone={async (m, isErr) => {
              if (isErr) { setSyncError(m); setSyncMsg(''); }
              else { setSyncMsg(m); setSyncError(''); }
              await load();
              onChanged();
            }}
          />
        </div>
      ) : (
        <div className="page-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary"
            disabled={syncingDownloads}
            onClick={syncFromDownloads}
            title="Scan ~/Downloads for statement CSVs and import with deduplication"
          >
            <DownloadIcon className="w-3.5 h-3.5" />
            <span>{syncingDownloads ? 'Syncing…' : 'Sync from Downloads'}</span>
          </button>
        </div>
      )}
      {(syncError || detail.syncError || (!detail.isManual && !detail.plaidLinked)) && (
        <div className="state-note error flex items-start gap-1.5">
          <span className="font-semibold shrink-0">Sync issue:</span>
          <span>
            {syncError ||
              detail.syncError ||
              `No Plaid connection linked for ${detail.institution || detail.name}. Scroll down to the Plaid section and click "+ Connect New Institution" to link it.`}
          </span>
        </div>
      )}
      {syncMsg && <div className="state-note ok">{syncMsg}</div>}
      {detail.stale && !detail.isManual && (
        <div className="stale-banner big">This account may be out of date. Try "Sync now" (or "Re-auth 2FA (0 Quota)" if login expired).</div>
      )}

      {detail.isManual && (
        <CsvImport
          accountId={detail.id}
          onSyncDone={async () => {
            await load();
            onChanged();
          }}
        />
      )}

      <div className="page-actions">
        {confirmStage === 0 && (
          <button className="btn btn-danger" onClick={() => setConfirmStage(1)}>
            {detail.archived ? 'Unarchive account' : 'Archive account'}
          </button>
        )}
        {confirmStage === 1 && (
          <div className="confirm-row">
            <span>{detail.archived ? 'Restore this account?' : 'Archive this account? Its transactions stay saved.'}</span>
            <button className="btn btn-danger btn-sm" onClick={toggleArchive}>Confirm</button>
            <button className="btn btn-sm" onClick={() => setConfirmStage(0)}>Cancel</button>
          </div>
        )}
      </div>
      {actionMsg && <div className="state-note error">{actionMsg}</div>}

      {/* Charts Section */}
      {!detail.disabled && txs && txs.length > 0 && (
        <div className="card overflow-hidden !p-0">
          <AccountCharts
            transactions={txs}
            categories={categories}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-0.5">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold text-[#18221b]">Account transactions</span>
            {(selectedMonth || selectedCategory) && (
              <button
                onClick={() => { setSelectedMonth(null); setSelectedCategory(null); }}
                className="text-xs text-[#185d3b] hover:underline font-medium cursor-pointer"
              >
                Clear filter
              </button>
            )}
          </div>
          <span className="font-mono-num text-xs font-bold text-[#555a54]">
            {filteredTxs && txs && (selectedMonth || selectedCategory)
              ? `${filteredTxs.length} of ${txs.length}`
              : txs
              ? txs.length
              : 0}
          </span>
        </div>
        <TransactionList transactions={filteredTxs || txs} loading={loading} />
      </div>

      {editing && (
        <EditAccountDialog
          account={detail}
          onClose={() => setEditing(false)}
          onSaved={async () => { setEditing(false); await load(); onChanged(); }}
        />
      )}
    </div>
  );
}

function AccountReauthButton({ accountId, onDone }) {
  const [linkState, setLinkState] = useState(null); // { token, itemId }
  const [busy, setBusy] = useState(false);

  const { open, ready } = usePlaidLink({
    token: linkState?.token || null,
    onSuccess: async () => {
      setBusy(true);
      try {
        const res = await endpoints.plaidUpdateComplete(linkState?.itemId);
        onDone(`Re-authenticated in place (0 quota used) — ${res.added ?? 0} new transaction(s).`, false);
      } catch (e) {
        onDone(`Re-auth sync failed: ${e.message}`, true);
      } finally {
        setLinkState(null);
        setBusy(false);
      }
    },
    onExit: () => setLinkState(null),
  });

  useEffect(() => {
    if (linkState?.token && ready) open();
  }, [linkState, ready, open]);

  async function startReauth() {
    setBusy(true);
    try {
      const res = await endpoints.plaidLinkToken({ accountId });
      setLinkState({ token: res.link_token, itemId: res.itemId });
    } catch (e) {
      onDone(`Cannot start 2FA Update Mode: ${e.message}`, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button className="btn" disabled={busy} onClick={startReauth} title="Refresh 2FA / login credentials in-place without consuming a new Plaid Item slot">
      {busy ? 'Opening 2FA…' : 'Re-auth 2FA (0 Quota)'}
    </button>
  );
}

function EditAccountDialog({ account, onClose, onSaved }) {
  const [name, setName] = useState(account.name || '');
  const [balance, setBalance] = useState(((account.balanceCents || 0) / 100).toFixed(2));
  const [limit, setLimit] = useState(account.limitCents != null ? (account.limitCents / 100).toFixed(2) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setSaving(true);
    setError('');
    try {
      const body = { name };
      if (account.isManual) body.balanceCents = Math.round(parseFloat(balance || '0') * 100);
      if (limit !== '') body.limitCents = Math.round(parseFloat(limit) * 100);
      await endpoints.updateAccount(account.id, body);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title="Edit account" onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      <div className="form-grid">
        <label>
          Name
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {account.isManual && (
          <label>
            Balance ($)
            <input type="number" step="0.01" value={balance} onChange={(e) => setBalance(e.target.value)} />
          </label>
        )}
        {account.kind === 'credit' && (
          <label>
            Limit ($)
            <input type="number" step="0.01" value={limit} onChange={(e) => setLimit(e.target.value)} />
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

function CsvImport({ accountId, onSyncDone }) {
  const { addNewTxIds } = useApp();
  const [csvText, setCsvText] = useState('');
  const [endDate, setEndDate] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloadSyncing, setDownloadSyncing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  function onFile(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(f);
  }

  async function syncFromDownloads() {
    setDownloadSyncing(true);
    setError('');
    setResult(null);
    try {
      const res = await endpoints.syncAccountDownloads(accountId);
      if (res.addedIds?.length) {
        addNewTxIds(res.addedIds);
      }
      if (!res.ok) {
        setError(res.error || 'Failed to sync from Downloads');
      } else {
        setResult(res);
        if (onSyncDone) onSyncDone();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setDownloadSyncing(false);
    }
  }

  async function doImport() {
    if (!csvText.trim()) { setError('Paste CSV text or choose a file first.'); return; }
    if (!endDate) { setError('Set the statement end date.'); return; }
    setImporting(true);
    setError('');
    setResult(null);
    try {
      const res = await endpoints.importStatementCsv(accountId, csvText, endDate);
      if (res.addedIds?.length) {
        addNewTxIds(res.addedIds);
      }
      setResult(res);
      if (onSyncDone) onSyncDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <section className="card">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <h3 className="m-0">Import CSV statement</h3>
        <button
          className="btn btn-sm btn-primary shrink-0"
          disabled={downloadSyncing || importing}
          onClick={syncFromDownloads}
          title="Auto-detect and import matching statement CSV from ~/Downloads"
        >
          <DownloadIcon className="w-3.5 h-3.5" />
          <span>{downloadSyncing ? 'Scanning Downloads…' : 'Sync from Downloads'}</span>
        </button>
      </div>
      <div className="text-xs text-[#6f746d] mb-3">
        Click <strong>Sync from Downloads</strong> to automatically import your downloaded statement with deduplication, or manually upload/paste below:
      </div>
      <div className="form-grid">
        <label>
          CSV file
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
        </label>
        <label>
          Statement end date
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
        <label>
          …or paste CSV text
          <textarea rows={5} value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder="Paste statement CSV here" />
        </label>
      </div>
      {error && <div className="state-note error">{error}</div>}
      {result && (
        <div className="state-note ok">
          {result.message || `Imported ${result.imported ?? 0}, skipped ${result.skipped ?? 0}.`}
        </div>
      )}
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={importing || downloadSyncing} onClick={doImport}>
          {importing ? 'Importing…' : 'Import CSV'}
        </button>
      </div>
    </section>
  );
}

function PlaidConnect() {
  const { refreshAll } = useApp();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  // linkSession: { token, mode: 'create' | 'update', itemId: number | null, isOAuthRedirect?: boolean }
  const [linkSession, setLinkSession] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState(null);

  const loadStatus = useCallback(async () => {
    try {
      const s = await endpoints.plaidStatus();
      setStatus(s);
    } catch {
      setStatus({ configured: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    // Resume OAuth redirect if returning from bank OAuth flow
    if (window.location.search.includes('oauth_state_id=')) {
      const saved = localStorage.getItem('plaid_link_session');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setLinkSession({ ...parsed, isOAuthRedirect: true });
        } catch { /* ignore */ }
      }
    }
  }, [loadStatus]);

  const linkConfig = {
    token: linkSession?.token || null,
    ...(linkSession?.isOAuthRedirect ? { receivedRedirectUri: window.location.href } : {}),
    onSuccess: async (publicToken) => {
      setBusy(true);
      setMsg('');
      const currentSession = linkSession;
      localStorage.removeItem('plaid_link_session');
      if (window.location.search.includes('oauth_state_id=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      try {
        if (currentSession?.mode === 'update') {
          const res = await endpoints.plaidUpdateComplete(currentSession.itemId);
          setMsg(`Re-authenticated ${res.item?.institutionName || 'institution'} in-place (0 quota used) — ${res.added ?? 0} new transaction(s).`);
        } else {
          const res = await endpoints.plaidExchange(publicToken);
          setMsg(`Connected ${res.item?.institutionName || 'bank'} — ${res.added ?? 0} new transaction(s).`);
        }
        setLinkSession(null);
        await loadStatus();
        refreshAll();
      } catch (e) {
        setMsg(`Could not complete bank link: ${e.message}`);
      } finally {
        setBusy(false);
      }
    },
    onExit: () => {
      localStorage.removeItem('plaid_link_session');
      setLinkSession(null);
    },
  };

  const { open, ready } = usePlaidLink(linkConfig);

  useEffect(() => {
    if (linkSession?.token && ready) open();
  }, [linkSession, ready, open]);

  async function startLink(opts = {}) {
    setBusy(true);
    setMsg('');
    try {
      const res = await endpoints.plaidLinkToken(opts);
      const session = { token: res.link_token, mode: res.mode || 'create', itemId: res.itemId || null };
      localStorage.setItem('plaid_link_session', JSON.stringify(session));
      setLinkSession(session);
    } catch (e) {
      setMsg(`Could not start bank link: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(id) {
    setBusy(true);
    setMsg('');
    try {
      await endpoints.plaidRemoveItem(id);
      setConfirmRemoveId(null);
      setMsg('Removed institution via Plaid /item/remove.');
      await loadStatus();
      refreshAll();
    } catch (e) {
      setMsg(`Remove failed: ${e.message}`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return null;

  if (!status || !status.configured) {
    return (
      <div className="plaid-box">
        <span>Plaid not configured — set PLAID_* in .env</span>
      </div>
    );
  }

  const items = status.items || [];
  return (
    <div className="plaid-box" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <span>
          <strong>Plaid ({status.env || 'production'}):</strong>{' '}
          {items.length > 0 ? `${items.length} institution(s) linked` : 'No institutions linked yet'}
        </span>
        <button
          className="btn btn-sm"
          disabled={busy}
          onClick={() => startLink({})}
          title="Only use this once per new financial institution. Use Re-auth 2FA for existing banks!"
        >
          {busy ? 'Starting…' : '+ Connect New Institution (Uses 1 Quota)'}
        </button>
      </div>

      {items.map((it) => (
        <div
          key={it.id}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 10px',
            borderRadius: '8px',
            background: 'rgba(128,128,128,0.08)',
          }}
        >
          <div>
            <strong>{it.institutionName}</strong>
            {it.lastSyncAt && <span className="muted small"> · Synced {dateLabel(it.lastSyncAt.slice(0, 10))}</span>}
            {it.lastError && <div className="state-note error" style={{ marginTop: '4px' }}>{it.lastError}</div>}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              className="btn btn-sm btn-primary"
              disabled={busy}
              onClick={() => startLink({ itemId: it.id })}
              title="Refresh 2FA / expired login in-place (costs 0 quota)"
            >
              Re-auth 2FA (0 Quota)
            </button>
            <button
              className="btn btn-sm"
              disabled={busy}
              onClick={() => startLink({ itemId: it.id, accountSelectionEnabled: true })}
              title="Add newly opened accounts to this institution via Update Mode (costs 0 quota)"
            >
              + Add Accounts (0 Quota)
            </button>
            {confirmRemoveId === it.id ? (
              <>
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => removeItem(it.id)}>
                  Confirm /item/remove
                </button>
                <button className="btn btn-sm" onClick={() => setConfirmRemoveId(null)}>Cancel</button>
              </>
            ) : (
              <button className="btn btn-sm" disabled={busy} onClick={() => setConfirmRemoveId(it.id)}>
                Unlink
              </button>
            )}
          </div>
        </div>
      ))}

      {msg && <div className="muted small">{msg}</div>}
    </div>
  );
}

