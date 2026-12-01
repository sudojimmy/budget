import React, { useMemo, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { dateLabel } from '../lib/format.js';
import { CloseIcon, FilterIcon } from './Icons.jsx';

export function FilterControls({ inModal = false, onClose }) {
  const {
    filters, setFilter, setDateMode, setTab,
    accounts, categories, projects,
  } = useApp();

  const institutions = useMemo(() => {
    const map = new Map();
    (accounts || []).forEach((a) => {
      if (a.institution) map.set(a.institution, a.institution);
    });
    return [...map.keys()].sort();
  }, [accounts]);

  const excludeReimbursable = filters.reimbursable === 'no';

  return (
    <div className="flex flex-col gap-4">
      {/* Time period segmented control */}
      <div>
        <div className="text-[11px] font-semibold text-[#6f746d] mb-1.5 uppercase tracking-wider">
          Time period
        </div>
        <div className="grid grid-cols-2 bg-[#f4f4ef] p-1 rounded-xl gap-1">
          {[
            ['month', 'This month'],
            ['90', 'Past 90 days'],
            ['ytd', 'YTD'],
            ['custom', 'Custom'],
          ].map(([mode, label]) => {
            const active = filters.dateMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  if (mode === 'custom') {
                    setDateMode('custom', { start: filters.start, end: filters.end });
                  } else {
                    setDateMode(mode);
                  }
                }}
                className={`border-none rounded-lg py-1.5 px-2 text-xs cursor-pointer transition-all ${
                  active
                    ? 'bg-white text-[#18221b] font-semibold shadow-2xs'
                    : 'bg-transparent text-[#6f746d] font-medium hover:text-[#18221b]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {filters.dateMode === 'custom' && (
          <div className="grid grid-cols-2 gap-2 mt-2.5">
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-[#555a54]">
              <span>Start</span>
              <input
                type="date"
                value={filters.start}
                max={filters.end || undefined}
                onChange={(e) => setFilter({ start: e.target.value, dateMode: 'custom' })}
                className="!bg-[#fafaf7] !border-[#e6e5de] !rounded-lg !py-1.5 !px-2 !text-xs font-mono-num"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-semibold text-[#555a54]">
              <span>End</span>
              <input
                type="date"
                value={filters.end}
                min={filters.start || undefined}
                onChange={(e) => setFilter({ end: e.target.value, dateMode: 'custom' })}
                className="!bg-[#fafaf7] !border-[#e6e5de] !rounded-lg !py-1.5 !px-2 !text-xs font-mono-num"
              />
            </label>
          </div>
        )}
      </div>

      {/* Category, Bank, Project Selects */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-[#6f746d] uppercase tracking-wider">
            Category
          </label>
          <select
            value={filters.unbudgeted ? '__unbudgeted__' : filters.categoryKey}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__unbudgeted__') {
                setFilter({ categoryKey: '', unbudgeted: true });
              } else {
                setFilter({ categoryKey: v, unbudgeted: false });
              }
            }}
            className="w-full bg-[#fafaf7] hover:bg-[#f4f4ef] border border-[#e6e5de] rounded-xl px-3 py-2 text-xs font-semibold text-[#18221b] cursor-pointer"
          >
            <option value="">All categories</option>
            <option value="__unbudgeted__">Unbudgeted categories</option>
            {(categories || []).map((c) => (
              <option key={c.key} value={c.key}>
                {c.emoji ? `${c.emoji} ` : ''}{c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-semibold text-[#6f746d] uppercase tracking-wider">
            Bank
          </label>
          <select
            value={filters.institution}
            onChange={(e) => setFilter({ institution: e.target.value })}
            className="w-full bg-[#fafaf7] hover:bg-[#f4f4ef] border border-[#e6e5de] rounded-xl px-3 py-2 text-xs font-semibold text-[#18221b] cursor-pointer"
          >
            <option value="">All banks</option>
            {institutions.map((i) => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>
        </div>

        {(projects || []).some((p) => !p.archived) && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-[#6f746d] uppercase tracking-wider">
              Project
            </label>
            <select
              value={filters.projectId}
              onChange={(e) => setFilter({ projectId: e.target.value })}
              className="w-full bg-[#fafaf7] hover:bg-[#f4f4ef] border border-[#e6e5de] rounded-xl px-3 py-2 text-xs font-semibold text-[#18221b] cursor-pointer"
            >
              <option value="">All projects</option>
              {(projects || []).filter((p) => !p.archived).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Toggle switches */}
      <div className="flex flex-col divide-y divide-[#efeee8] border-t border-b border-[#efeee8] pt-1">
        <div className="flex items-center justify-between py-2.5 gap-3">
          <div>
            <div className="text-xs font-bold text-[#18221b]">Reimbursable</div>
            <div className="text-[11px] text-[#6f746d]">Exclude reimbursable</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={excludeReimbursable}
            className={`switch ${excludeReimbursable ? 'on' : ''}`}
            onClick={() => setFilter({ reimbursable: excludeReimbursable ? '' : 'no' })}
          >
            <span className="knob" />
          </button>
        </div>

        <div className="flex items-center justify-between py-2.5 gap-3">
          <div>
            <div className="text-xs font-bold text-[#18221b]">Actual spending</div>
            <div className="text-[11px] text-[#6f746d]">Exclude cash movements</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={filters.excludeFundMovements}
            className={`switch ${filters.excludeFundMovements ? 'on' : ''}`}
            onClick={() => setFilter({ excludeFundMovements: !filters.excludeFundMovements })}
          >
            <span className="knob" />
          </button>
        </div>

        <div className="flex items-center justify-between py-2.5 gap-3">
          <div>
            <div className="text-xs font-bold text-[#18221b]">Linked refunds</div>
            <div className="text-[11px] text-[#6f746d] flex items-center gap-1.5 flex-wrap">
              <span>Hide linked refunds</span>
              <span>·</span>
              <button
                type="button"
                className="text-action !text-[11px]"
                onClick={() => {
                  if (onClose) onClose();
                  setTab('settings');
                }}
              >
                Manage →
              </button>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={filters.hideRefunded}
            className={`switch ${filters.hideRefunded ? 'on' : ''}`}
            onClick={() => setFilter({ hideRefunded: !filters.hideRefunded })}
          >
            <span className="knob" />
          </button>
        </div>
      </div>
    </div>
  );
}

// Dedicated Desktop Aside (Always visible on lg and up)
export function FilterAside() {
  const {
    filters, setFilter, categoryLabel, projects, defaultsForMode,
  } = useApp();

  const tags = useMemo(() => {
    const list = [];
    if (filters.dateMode === 'month') list.push({ key: 'date', label: 'This month' });
    else if (filters.dateMode === 'ytd') list.push({ key: 'date', label: 'YTD' });
    else if (filters.dateMode === 'custom') list.push({ key: 'date', label: `${dateLabel(filters.start)} – ${dateLabel(filters.end)}` });
    if (filters.unbudgeted) list.push({ key: 'unbudgeted', label: 'Unbudgeted categories' });
    if (filters.categoryKey) list.push({ key: 'categoryKey', label: categoryLabel(filters.categoryKey) });
    if (filters.institution) list.push({ key: 'institution', label: filters.institution });
    if (filters.reimbursable === '') list.push({ key: 'reimbursable', label: 'Incl. reimbursable' });
    if (filters.reimbursable === 'yes') list.push({ key: 'reimbursable', label: 'Reimbursable only' });
    if (filters.projectId) {
      const p = (projects || []).find((x) => String(x.id) === String(filters.projectId));
      list.push({ key: 'projectId', label: `Project: ${p ? p.name : filters.projectId}` });
    }
    if (!filters.excludeFundMovements) list.push({ key: 'excludeFundMovements', label: 'Incl. cash movement' });
    if (!filters.hideRefunded) list.push({ key: 'hideRefunded', label: 'Showing linked refunds' });
    return list;
  }, [filters, projects, categoryLabel]);

  const clearAllFilters = () => {
    setFilter({
      dateMode: '90',
      merchant: '',
      categoryKey: '',
      unbudgeted: false,
      institution: '',
      reimbursable: 'no',
      projectId: '',
      excludeFundMovements: true,
      hideRefunded: true,
      ...(defaultsForMode ? defaultsForMode('90') : {}),
    });
  };

  return (
    <aside className="hidden lg:flex flex-col sticky top-6 w-[310px] xl:w-[330px] bg-white border border-[#e6e5de] rounded-2xl shadow-sm p-4 gap-4 shrink-0 max-h-[calc(100vh-3.5rem)] overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 border-b border-[#efeee8]">
        <div className="flex items-center gap-2">
          <FilterIcon className="w-4 h-4 text-[#185d3b]" />
          <h3 className="m-0 text-sm font-semibold text-[#18221b]">Filters</h3>
          {tags.length > 0 && (
            <span className="w-5 h-5 rounded-full bg-[#185d3b] text-white text-[10px] font-bold flex items-center justify-center font-mono-num">
              {tags.length}
            </span>
          )}
        </div>
        {tags.length > 0 && (
          <button
            type="button"
            className="text-action !text-xs font-semibold"
            onClick={clearAllFilters}
          >
            Reset all
          </button>
        )}
      </div>

      <FilterControls inModal={false} />
    </aside>
  );
}

// Default export: Top search input, active tags, and mobile floating filter trigger/modal
export default function FilterBar() {
  const {
    filters, setFilter, clearFilter, projects, categoryLabel,
  } = useApp();
  const [modalOpen, setModalOpen] = useState(false);

  const tags = useMemo(() => {
    const list = [];
    if (filters.dateMode === 'month') list.push({ key: 'date', label: 'This month' });
    else if (filters.dateMode === 'ytd') list.push({ key: 'date', label: 'YTD' });
    else if (filters.dateMode === 'custom') list.push({ key: 'date', label: `${dateLabel(filters.start)} – ${dateLabel(filters.end)}` });
    if (filters.unbudgeted) list.push({ key: 'unbudgeted', label: 'Unbudgeted categories' });
    if (filters.categoryKey) list.push({ key: 'categoryKey', label: categoryLabel(filters.categoryKey) });
    if (filters.institution) list.push({ key: 'institution', label: filters.institution });
    if (filters.reimbursable === '') list.push({ key: 'reimbursable', label: 'Incl. reimbursable' });
    if (filters.reimbursable === 'yes') list.push({ key: 'reimbursable', label: 'Reimbursable only' });
    if (filters.projectId) {
      const p = (projects || []).find((x) => String(x.id) === String(filters.projectId));
      list.push({ key: 'projectId', label: `Project: ${p ? p.name : filters.projectId}` });
    }
    if (!filters.excludeFundMovements) list.push({ key: 'excludeFundMovements', label: 'Incl. cash movement' });
    if (!filters.hideRefunded) list.push({ key: 'hideRefunded', label: 'Showing linked refunds' });
    return list;
  }, [filters, projects, categoryLabel]);

  return (
    <>
      {/* Full-width search bar */}
      <div className="flex flex-col gap-2">
        <input
          type="text"
          value={filters.merchant}
          placeholder="Search by merchant, category, or account"
          onChange={(e) => setFilter({ merchant: e.target.value })}
          className="!w-full !bg-white !border-[#e6e5de] !rounded-xl !px-4 !py-3 !text-sm placeholder:text-[#8d918b]"
        />

        {tags.length > 0 && (
          <div className="filter-tags">
            {tags.map((t) => (
              <span key={t.key + t.label} className="filter-tag">
                {t.label}
                <button aria-label={`Remove ${t.label}`} onClick={() => clearFilter(t.key)}>
                  <CloseIcon className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Floating circular filter button on mobile/tablet (hidden on lg and up) */}
      <button
        onClick={() => setModalOpen(true)}
        aria-label="Filter transactions"
        title="Filter transactions"
        className="lg:hidden fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-[#f7f7f2]/95 backdrop-blur-md border border-[#e2e1d8] shadow-[0_8px_24px_rgba(24,34,27,0.12)] flex items-center justify-center text-[#18221b] hover:bg-white cursor-pointer transition-all hover:scale-105"
      >
        <FilterIcon className="w-5 h-5" />
      </button>

      {/* Mobile/Tablet Modal */}
      {modalOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-[#fafaf7] border border-[#e6e5de] rounded-3xl w-full max-w-[440px] max-h-[92vh] overflow-y-auto shadow-2xl p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between">
              <h3 className="!text-lg !font-semibold text-[#18221b] m-0">Filter transactions</h3>
              <button
                onClick={() => setModalOpen(false)}
                aria-label="Close filters"
                className="w-8 h-8 rounded-full bg-[#efefea] hover:bg-[#e3e3dc] border-none flex items-center justify-center text-[#18221b] cursor-pointer transition-colors"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <FilterControls inModal onClose={() => setModalOpen(false)} />

            <button
              onClick={() => setModalOpen(false)}
              className="w-full bg-[#146c43] hover:bg-[#105836] text-white border-none font-semibold text-sm py-3 rounded-xl cursor-pointer transition-colors mt-1"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
