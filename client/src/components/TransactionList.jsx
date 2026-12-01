import React, { useMemo } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { fmtCents, fmtSigned, monthLabel } from '../lib/format.js';
import { ChevronRightIcon, FolderIcon, RefreshIcon } from './Icons.jsx';
import FILogo from './FILogo.jsx';

function BankBadge({ institution }) {
  if (!institution) return null;
  return <FILogo name={institution} size={16} />;
}

export function ProjectBadgeIcon({ emoji, className = 'w-4 h-4' }) {
  if (emoji) return <span className="leading-none">{emoji}</span>;
  return <FolderIcon className={className} />;
}

export default function TransactionList({
  transactions,
  loading,
  error,
  batchMode,
  selected,
  onToggleSelect,
  onToggleAll,
  compact,
  groupByMonth = true,
}) {
  const { openDetail, categories, newTxIds, clearAllNewTxIds } = useApp();

  const monthGroups = useMemo(() => {
    if (!groupByMonth || !transactions || transactions.length === 0) return null;
    const map = new Map();
    for (const t of transactions) {
      const mk = t.date && /^\d{4}-\d{2}/.test(t.date) ? t.date.slice(0, 7) : 'other';
      let g = map.get(mk);
      if (!g) {
        g = {
          monthKey: mk,
          label: mk !== 'other' ? monthLabel(mk) : 'Other',
          transactions: [],
          netCents: 0,
        };
        map.set(mk, g);
      }
      g.transactions.push(t);
      const amt = Math.abs(t.amountCents || 0);
      const signed = t.kind === 'income' ? amt : -amt;
      g.netCents += signed;
    }
    return Array.from(map.values());
  }, [groupByMonth, transactions]);

  const hasNewInList = useMemo(() => {
    if (!newTxIds || newTxIds.size === 0 || !Array.isArray(transactions) || transactions.length === 0) return false;
    return transactions.some((t) => newTxIds.has(Number(t.id)));
  }, [newTxIds, transactions]);

  if (loading && (!transactions || transactions.length === 0)) {
    return <div className="state-note">Loading transactions…</div>;
  }
  if (error) return <div className="state-note error">Couldn't load transactions: {error}</div>;
  if (!transactions || transactions.length === 0) {
    return <div className="state-note">No transactions found.</div>;
  }

  const catMap = new Map((categories || []).map((c) => [c.key, c]));
  const allSelected = selected && transactions.every((t) => selected.has(t.id));

  const renderRow = (t) => {
    const amt = Math.abs(t.amountCents || 0);
    const isInflow = t.kind === 'income';
    const checked = selected ? selected.has(t.id) : false;
    const isNew = newTxIds && newTxIds.has(Number(t.id));
    const cat = catMap.get(t.categoryKey);
    const emoji = cat?.emoji || '•';
    const catName = cat?.label || t.categoryKey || 'Other';
    const projCat = t.projectCategoryKey ? catMap.get(t.projectCategoryKey) : null;

    return (
      <div
        key={t.id}
        className={`tx-row cursor-pointer ${checked ? 'bg-[#f1f8f4]' : ''} ${isNew ? '!bg-[#f3faf5] border-l-[3px] !border-l-[#185d3b]' : ''}`}
        onClick={() => (batchMode ? onToggleSelect(t.id) : openDetail(t))}
      >
        {batchMode && (
          <input
            type="checkbox"
            className="tx-check"
            checked={checked}
            onChange={(e) => {
              e.stopPropagation();
              onToggleSelect(t.id);
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${t.merchant}`}
          />
        )}

        <div className="text-xl shrink-0 w-7 text-center" title={catName}>
          {emoji}
        </div>

        <div className="tx-main">
          <div className="tx-merchant">
            <span className="truncate">{t.merchant || 'Unknown merchant'}</span>
            {t.reimbursable ? (
              <span
                className="inline-flex items-center justify-center w-4.5 h-4.5 rounded-md bg-[#dcebe3] text-[#146c43] shrink-0"
                title="Reimbursable"
              >
                <RefreshIcon className="w-3 h-3" />
              </span>
            ) : null}
            {t.projectName && (
              <span
                className="inline-flex items-center justify-center text-[#3a5a68] text-xs shrink-0"
                title={
                  projCat
                    ? `Project: ${t.projectName} (counts toward ${projCat.label} budget)`
                    : `Project: ${t.projectName}`
                }
              >
                <ProjectBadgeIcon name={t.projectName} emoji={t.projectEmoji} className="w-3.5 h-3.5" />
              </span>
            )}
            {isNew && (
              <span
                className="pill pill-new inline-flex items-center gap-1 font-bold shrink-0"
                title="Newly synced transaction"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#185d3b]" />
                <span>new</span>
              </span>
            )}
            {t.pending ? <span className="pill pill-pending">pending</span> : null}
            {t.refundOfId ? <span className="pill pill-refunded">refunded</span> : null}
            {t.refundLinkId && !t.refundOfId ? <span className="pill pill-link">linked</span> : null}
          </div>

          <div className="tx-sub">
            <BankBadge institution={t.institution || t.accountName} />
            <span>{t.institution || t.accountName || 'Account'}</span>
            <span>·</span>
            <span className="font-mono-num">{t.date}</span>
            <span>·</span>
            <span>{catName}</span>
            {t.projectName && (
              <>
                <span>·</span>
                <span
                  className="inline-flex items-center gap-1 rounded-md bg-[#eef4f6] text-[#2c5263] border border-[#d3e2e8] px-1.5 py-0.5 text-[11px] font-medium leading-none"
                  title={
                    projCat
                      ? `Belongs to project "${t.projectName}" — counted in ${projCat.label} budget`
                      : `Belongs to project "${t.projectName}"`
                  }
                >
                  <ProjectBadgeIcon name={t.projectName} emoji={t.projectEmoji} className="w-3 h-3" />
                  <span>{t.projectName}</span>
                  {projCat && (
                    <span className="text-[#185d3b] font-semibold">
                      → {projCat.emoji ? `${projCat.emoji} ` : ''}{projCat.label}
                    </span>
                  )}
                </span>
              </>
            )}
            {t.notes && (
              <>
                <span>·</span>
                <span className="italic text-[#8d918b] truncate max-w-[160px]">“{t.notes}”</span>
              </>
            )}
          </div>
        </div>

        <div className={`tx-amt ${isInflow ? 'in' : 'out'}`}>
          {isInflow ? `+${fmtCents(amt)}` : `-${fmtCents(amt)}`}
        </div>

        <button
          className="icon-btn tx-chevron !w-6 !h-6"
          onClick={(e) => {
            e.stopPropagation();
            openDetail(t);
          }}
          aria-label="Transaction details"
          title="View details"
        >
          <ChevronRightIcon className="w-4 h-4" />
        </button>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {hasNewInList && (
        <div className="flex items-center justify-between px-3 py-1.5 bg-[#f1f8f4] border border-[#c4e2d2] rounded-xl text-xs text-[#185d3b]">
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#185d3b] animate-pulse" />
            <span>Newly synced transactions indicated below</span>
          </span>
          <button
            type="button"
            className="linklike text-xs font-semibold text-[#185d3b] hover:underline"
            onClick={clearAllNewTxIds}
          >
            Dismiss indicators
          </button>
        </div>
      )}

      {batchMode && (
        <div className="bg-white border border-[#e6e5de] rounded-xl px-4 py-2.5 flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#18221b] cursor-pointer">
            <input
              type="checkbox"
              checked={!!allSelected}
              onChange={onToggleAll}
              aria-label="Select all"
            />
            <span>Select all ({selected ? selected.size : 0} of {transactions.length} selected)</span>
          </label>
        </div>
      )}

      {monthGroups ? (
        <div className={`flex flex-col ${compact ? 'gap-3.5' : 'gap-6'}`}>
          {monthGroups.map((group) => (
            <div key={group.monthKey} className="flex flex-col gap-1.5">
              <div
                className={`${
                  compact
                    ? 'relative px-1 py-1'
                    : 'sticky top-0 z-10 bg-[#f8f8f4] py-1.5 px-1 shadow-[0_1px_0_0_#efeee8]'
                } flex items-center justify-between`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`${
                      compact ? 'text-[11px]' : 'text-xs'
                    } font-bold uppercase tracking-wider text-[#555a54]`}
                  >
                    {group.label}
                  </span>
                  <span className="font-mono-num text-[11px] text-[#8d918b]">
                    · {group.transactions.length} {group.transactions.length === 1 ? 'transaction' : 'transactions'}
                  </span>
                </div>
                <span
                  className={`font-mono-num text-xs font-semibold ${
                    group.netCents > 0 ? 'text-[#185d3b]' : 'text-[#3b413a]'
                  }`}
                  title="Net flow for this month"
                >
                  {fmtSigned(group.netCents)}
                </span>
              </div>
              <div className={`tx-list ${compact ? 'tx-list-compact' : ''}`}>
                {group.transactions.map(renderRow)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className={`tx-list ${compact ? 'tx-list-compact' : ''}`}>
          {transactions.map(renderRow)}
        </div>
      )}
    </div>
  );
}
