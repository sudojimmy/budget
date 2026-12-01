import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import {
  addMonths, currentMonthKey, fmtCents, monthEndISO, monthLabel, monthStartISO, todayISO,
} from '../lib/format.js';
import TransactionList from '../components/TransactionList.jsx';
import BudgetHistoryChart from '../components/BudgetHistoryChart.jsx';
import Dialog from '../components/Dialog.jsx';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PencilIcon,
  PlusIcon,
} from '../components/Icons.jsx';

const CAT_COLORS = {
  dining: '#c86d3b',
  entertainment: '#5c667a',
  groceries: '#1f7a53',
  housing: '#8c5a3c',
  shopping: '#b83b6a',
  transport: '#3b6e9c',
  utilities: '#b8862d',
  gifts: '#b84a5a',
  insurance: '#38627a',
  pets: '#9a5238',
  travel: '#29788a',
  health: '#2b8a6e',
  bills: '#6a5d7b',
  education: '#4a6fa5',
};

function colorForCat(key) {
  return CAT_COLORS[key] || '#185d3b';
}

export default function Budgets() {
  const { setTab, refreshAll, refreshTick } = useApp();
  const curMonth = currentMonthKey();
  const [month, setMonth] = useState(curMonth);
  const [mpOpen, setMpOpen] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedBudget, setSelectedBudget] = useState(null);
  const [rowDialog, setRowDialog] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [sideTxs, setSideTxs] = useState(null);
  const [sideLoading, setSideLoading] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [includeRollover, setIncludeRollover] = useState(() => {
    if (typeof window === 'undefined') return true;
    const stored = localStorage.getItem('budget_app_rollover');
    return stored !== null ? stored === 'true' : true;
  });

  const toggleRollover = useCallback(() => {
    setIncludeRollover((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('budget_app_rollover', String(next));
      } catch {}
      return next;
    });
  }, []);

  const [annualMonthOnly, setAnnualMonthOnly] = useState(() => {
    if (typeof window === 'undefined') return false;
    const stored = localStorage.getItem('budget_app_annual_month_only');
    return stored !== null ? stored === 'true' : false;
  });

  const toggleAnnualMonthOnly = useCallback(() => {
    setAnnualMonthOnly((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('budget_app_annual_month_only', String(next));
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const viewedYear = month.slice(0, 4);
  const viewedMonNum = Number(month.slice(5, 7));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const budgetRes = await endpoints.budgets(month);
      setData(budgetRes);
    } catch (e) {
      setError(e.message);
      setData(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [month]);

  useEffect(() => { load(); }, [load]);

  const loadSide = useCallback(async (row) => {
    if (!row) return;
    setSideLoading(true);
    try {
      const isUnbudgeted = !!row.isUnbudgeted;
      const isIncome = !!row.isIncome;
      const list = await endpoints.transactions({
        start: isUnbudgeted
          ? `${viewedYear}-01-01`
          : row.period === 'annual' && !annualMonthOnly
          ? `${viewedYear}-01-01`
          : monthStartISO(month),
        end: isUnbudgeted
          ? month < curMonth
            ? monthEndISO(month)
            : todayISO()
          : monthEndISO(month),
        categoryKey: isUnbudgeted ? undefined : row.categoryKey,
        unbudgeted: isUnbudgeted ? 'true' : undefined,
        reimbursable: isIncome ? undefined : 'false',
        excludeFundMovements: isIncome ? 'false' : 'true',
        hideRefunded: 'true',
      });
      setSideTxs(Array.isArray(list) ? list : []);
    } catch {
      setSideTxs([]);
    } finally {
      setSideLoading(false);
    }
  }, [month, viewedYear, curMonth, annualMonthOnly]);

  const selectedBudgetRef = useRef(selectedBudget);
  selectedBudgetRef.current = selectedBudget;

  useEffect(() => {
    if (refreshTick > 0) {
      load(true);
      if (selectedBudgetRef.current) {
        loadSide(selectedBudgetRef.current);
      }
    }
  }, [refreshTick, load, loadSide]);

  // Keep selectedBudget updated when month/data changes
  useEffect(() => {
    if (!selectedBudget) return;
    if (selectedBudget.isIncome) {
      if (data?.income?.rows) {
        const updated = data.income.rows.find((r) => r.categoryKey === selectedBudget.categoryKey);
        if (updated && updated.totalCents !== selectedBudget.spentCents) {
          setSelectedBudget((prev) => ({
            ...prev,
            spentCents: updated.totalCents,
          }));
        }
      }
      return;
    }
    if (selectedBudget.isUnbudgeted) {
      if (data && typeof data.unbudgetedYtdCents === 'number' && selectedBudget.spentCents !== data.unbudgetedYtdCents) {
        setSelectedBudget((prev) => ({
          ...prev,
          spentCents: data.unbudgetedYtdCents,
        }));
      }
      return;
    }
    if (!data?.rows) return;
    const updated = data.rows.find((r) => r.budgetId === selectedBudget.budgetId);
    if (updated) {
      if (
        updated.spentCents !== selectedBudget.spentCents ||
        updated.incomingRolloverCents !== selectedBudget.incomingRolloverCents ||
        updated.monthSpentCents !== selectedBudget.monthSpentCents
      ) {
        setSelectedBudget(updated);
      }
    }
  }, [data, selectedBudget?.isIncome, selectedBudget?.isUnbudgeted, selectedBudget?.categoryKey, selectedBudget?.budgetId, selectedBudget?.spentCents, selectedBudget?.incomingRolloverCents, selectedBudget?.monthSpentCents]);

  function handleRowClick(row) {
    if (selectedBudget && selectedBudget.budgetId === row.budgetId) {
      setSelectedBudget(null);
      return;
    }
    setSelectedBudget(row);
    loadSide(row);
  }

  function handleIncomeClick(inc) {
    if (selectedBudget && selectedBudget.isIncome && selectedBudget.categoryKey === inc.categoryKey) {
      setSelectedBudget(null);
      return;
    }
    const incomeRow = {
      isIncome: true,
      budgetId: `income-${inc.categoryKey}`,
      categoryKey: inc.categoryKey,
      label: inc.label || 'Income',
      emoji: inc.emoji || '💰',
      period: 'monthly',
      limitCents: 0,
      spentCents: inc.totalCents,
    };
    setSelectedBudget(incomeRow);
    loadSide(incomeRow);
  }

  function handleUnbudgetedClick() {
    if (selectedBudget && selectedBudget.isUnbudgeted) {
      setSelectedBudget(null);
      return;
    }
    const unbudgetedRow = {
      isUnbudgeted: true,
      budgetId: 'unbudgeted',
      categoryKey: '',
      label: 'Unbudgeted',
      emoji: 'Σ',
      period: 'annual',
      limitCents: 0,
      spentCents: data ? data.unbudgetedYtdCents : 0,
    };
    setSelectedBudget(unbudgetedRow);
    loadSide(unbudgetedRow);
  }

  const rows = (data && data.rows) || [];
  const incomeData = data?.income;
  const incomeRows = incomeData?.rows || [];
  const totalIncomeCents = incomeData?.totalCents || 0;
  const monthlyRows = useMemo(() => rows.filter((r) => r.period === 'monthly'), [rows]);
  const annualRows = useMemo(() => rows.filter((r) => r.period === 'annual'), [rows]);

  const { totalMonthlyLimitCents, totalMonthlySpentCents } = useMemo(() => {
    let limit = 0;
    let spent = 0;
    for (const r of monthlyRows) {
      limit += r.limitCents || 0;
      spent += r.spentCents || 0;
    }
    return { totalMonthlyLimitCents: limit, totalMonthlySpentCents: spent };
  }, [monthlyRows]);

  const totalMonthlyDiffCents = totalMonthlyLimitCents - totalMonthlySpentCents;

  const totalAnnualMonthSpentCents = useMemo(() => {
    return annualRows.reduce((sum, r) => sum + (r.monthSpentCents || 0), 0);
  }, [annualRows]);

  const annualBudgetTotalCents = useMemo(() => {
    let monthlySum = 0;
    let annualSum = 0;
    for (const r of rows) {
      if (r.period === 'monthly') monthlySum += r.limitCents || 0;
      else annualSum += r.limitCents || 0;
    }
    return annualSum + monthlySum * 12;
  }, [rows]);

  // Total budget spend from Jan 1 through the end of the viewed month
  const ytdSpentCents = useMemo(() => {
    if (data && typeof data.ytdBudgetSpentCents === 'number') {
      return data.ytdBudgetSpentCents;
    }
    let sum = 0;
    for (const r of rows) {
      if (r.period === 'monthly') {
        const janToPrevSpent = (viewedMonNum - 1) * (r.limitCents || 0) - (r.incomingRolloverCents || 0);
        sum += janToPrevSpent + (r.spentCents || 0);
      } else {
        sum += r.spentCents || 0;
      }
    }
    return sum;
  }, [data, rows, viewedMonNum]);

  const ytdPct = annualBudgetTotalCents > 0
    ? Math.max(0, (ytdSpentCents / annualBudgetTotalCents) * 100)
    : 0;
  const annualRemainingCents = annualBudgetTotalCents - ytdSpentCents;
  const totalRolloverCents = data?.totalIncomingRolloverCents || 0;

  const canNext = addMonths(month, 1) <= curMonth;

  function openSelectedInTransactions(b) {
    setSelectedBudget(null);
    if (b.isIncome) {
      setTab('transactions', {
        dateMode: 'custom',
        start: monthStartISO(month),
        end: monthEndISO(month),
        categoryKey: b.categoryKey,
        excludeFundMovements: false,
      });
      return;
    }
    if (b.isUnbudgeted) {
      setTab('transactions', {
        dateMode: month < curMonth ? 'custom' : 'ytd',
        start: `${viewedYear}-01-01`,
        end: month < curMonth ? monthEndISO(month) : todayISO(),
        categoryKey: '',
        unbudgeted: true,
        reimbursable: 'no',
        excludeFundMovements: true,
        hideRefunded: true,
      });
      return;
    }
    setTab('transactions', {
      dateMode: 'custom',
      start: b.period === 'annual' && !annualMonthOnly ? `${viewedYear}-01-01` : monthStartISO(month),
      end: monthEndISO(month),
      categoryKey: b.categoryKey,
      unbudgeted: false,
      reimbursable: 'no',
      excludeFundMovements: true,
      hideRefunded: true,
    });
  }

  return (
    <div
      className={
        selectedBudget
          ? 'budget-side-open flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_420px] lg:grid-cols-[minmax(0,1fr)_480px] xl:grid-cols-[minmax(0,1fr)_520px] gap-6 items-start'
          : 'page'
      }
    >
      <div className="page w-full min-w-0">
        {/* Header */}
        <div>
          <div className="kicker">Budgets</div>
          <div className="page-head">
            <h2>Plan your spending</h2>
            <button className="text-action" onClick={() => setAddOpen(true)}>
              <PlusIcon className="w-3.5 h-3.5" />
              <span>Set a budget</span>
            </button>
          </div>
        </div>

        {/* Month Picker Bar */}
        <div className="sticky top-4 z-20 w-full bg-white/95 backdrop-blur-md border border-[#e6e5de] rounded-xl p-2 flex items-center justify-between shadow-sm transition-shadow">
          <button
            type="button"
            className="w-8 h-8 rounded-lg bg-[#f2f2ec] hover:bg-[#e6e5de] flex items-center justify-center text-[#555a54] cursor-pointer transition-colors shrink-0"
            onClick={() => setMonth(addMonths(month, -1))}
            aria-label="Previous month"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="border-none bg-transparent text-sm font-semibold text-[#18221b] flex items-center justify-center gap-1.5 cursor-pointer px-3 py-1 rounded-lg hover:bg-[#f4f4ef] min-w-[160px]"
            onClick={() => setMpOpen((o) => !o)}
          >
            <span>{monthLabel(month)}</span>
            <ChevronDownIcon className="w-3.5 h-3.5 text-[#6f746d]" />
          </button>
          <button
            type="button"
            className="w-8 h-8 rounded-lg bg-[#f2f2ec] hover:bg-[#e6e5de] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center text-[#555a54] cursor-pointer transition-colors shrink-0"
            disabled={!canNext}
            onClick={() => canNext && setMonth(addMonths(month, 1))}
            aria-label="Next month"
          >
            <ChevronRightIcon className="w-4 h-4" />
          </button>

          {mpOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMpOpen(false)} />
              <div className="absolute top-[110%] left-1/2 -translate-x-1/2 z-50 bg-white border border-[#e6e5de] rounded-xl shadow-xl p-3 w-64">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#6f746d] mb-2 px-1">
                  {viewedYear}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {Array.from({ length: 12 }, (_, i) => {
                    const mk = `${viewedYear}-${String(i + 1).padStart(2, '0')}`;
                    const label = new Date(Number(viewedYear), i, 1).toLocaleString('en-US', { month: 'short' });
                    const disabled = mk > curMonth;
                    const active = mk === month;
                    return (
                      <button
                        key={mk}
                        disabled={disabled}
                        onClick={() => { setMonth(mk); setMpOpen(false); }}
                        className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${
                          active
                            ? 'bg-[#185d3b] border-[#185d3b] text-white font-semibold'
                            : 'bg-white border-[#e6e5de] text-[#18221b] hover:bg-[#f4f4ef] disabled:opacity-35 disabled:pointer-events-none'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {!data && loading && <div className="state-note">Loading budgets…</div>}
        {error && !data && <div className="state-note error">Couldn't load budgets: {error}</div>}

        {data && (
          <div className={`flex flex-col gap-5 transition-opacity duration-150 ${loading ? 'opacity-65 pointer-events-none' : ''}`}>
            {/* Annual Spending Budget Dark Hero Card */}
            <div className="bg-[#17211a] text-white rounded-2xl p-5 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-white">Annual spending budget</div>
                  <div className="text-xs text-[#9aa49c] mt-0.5">Annual limits + monthly limits × 12</div>
                </div>
                <div className="font-mono-num text-2xl font-bold tracking-tight text-white">
                  {fmtCents(annualBudgetTotalCents)}
                </div>
              </div>

              <div className="h-2 rounded-full bg-white/15 overflow-hidden my-4">
                <div
                  className="h-full rounded-full bg-[#188654] transition-all duration-300"
                  style={{ width: `${Math.min(100, ytdPct)}%` }}
                />
              </div>

              <div className="flex items-end justify-between gap-4">
                <div>
                  <div className="text-[11px] text-[#9aa49c]">
                    {month < curMonth
                      ? `Through ${new Date(Number(viewedYear), viewedMonNum - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' })}`
                      : 'Year to date'}
                  </div>
                  <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                    {fmtCents(ytdSpentCents)} · {Math.round(ytdPct)}%
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-[#9aa49c]">Remaining</div>
                  <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                    {fmtCents(annualRemainingCents)}
                  </div>
                </div>
              </div>
            </div>

            {/* Income Section (Above Monthly budgets) */}
            <div className="flex flex-col gap-2.5 mt-1">
              <div className="flex items-center justify-between px-0.5">
                <div>
                  <div className="text-[15px] font-semibold text-[#18221b]">Income</div>
                  <div className="text-xs text-[#6f746d]">Monthly earnings &amp; inflows (excluded from budget)</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-xs font-bold text-[#185d3b]">
                    +{fmtCents(totalIncomeCents)}
                  </span>
                  <span className="font-mono-num text-xs font-bold text-[#555a54]">{incomeRows.length}</span>
                </div>
              </div>

              <div className="bg-white border border-[#e6e5de] rounded-xl divide-y divide-[#efeee8] overflow-hidden">
                {incomeRows.map((inc) => {
                  const isSelected = selectedBudget && selectedBudget.isIncome && selectedBudget.categoryKey === inc.categoryKey;
                  return (
                    <div
                      key={inc.categoryKey}
                      className={`p-4 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#f1f6f3]' : 'hover:bg-[#fafaf7]'
                      }`}
                      onClick={() => handleIncomeClick(inc)}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xl leading-none shrink-0">{inc.emoji || '💰'}</span>
                          <div className="min-w-0">
                            <div className="font-semibold text-[14px] text-[#18221b] truncate">{inc.label}</div>
                            <div className="text-xs text-[#6f746d] truncate mt-0.5 font-normal">
                              {inc.merchants
                                ? inc.merchants.split(',').join(' · ')
                                : inc.count > 0
                                ? `${inc.count} transaction${inc.count === 1 ? '' : 's'}`
                                : 'No transactions this month'}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-mono-num font-bold text-sm text-[#185d3b]">
                              +{fmtCents(inc.totalCents)}
                            </div>
                            {inc.count > 0 && (
                              <div className="text-[11px] text-[#6f746d] font-mono-num mt-0.5">
                                {inc.count} txn{inc.count === 1 ? '' : 's'}
                              </div>
                            )}
                          </div>
                          <ChevronRightIcon className="w-4 h-4 text-[#8d918b]" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Monthly Budgets Section */}
            <div className="flex flex-col gap-2.5 mt-1">
              <div className="flex items-center justify-between px-0.5">
                <div>
                  <div className="text-[15px] font-semibold text-[#18221b]">Monthly budgets</div>
                  <div className="text-xs text-[#6f746d]">
                    {includeRollover
                      ? 'Unused budget rolls over within the year'
                      : 'True monthly spending vs. monthly budget'}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    className="flex items-center gap-2 cursor-pointer select-none bg-white border border-[#e6e5de] px-2.5 py-1 rounded-xl shadow-2xs hover:bg-[#fafaf7] transition-colors"
                    onClick={toggleRollover}
                    title={
                      includeRollover
                        ? 'Rollover is ON: click to view true monthly spending only'
                        : 'Rollover is OFF: click to include cumulative rollover'
                    }
                  >
                    <span className="text-xs font-semibold text-[#18221b]">Rollover</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={includeRollover}
                      aria-label="Toggle budget rollover"
                      className={`switch ${includeRollover ? 'on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRollover();
                      }}
                    >
                      <span className="knob" />
                    </button>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-[#555a54]">{monthlyRows.length}</span>
                </div>
              </div>

              {monthlyRows.length === 0 ? (
                <div className="state-note">No monthly budgets configured.</div>
              ) : (
                <div className="bg-white border border-[#e6e5de] rounded-xl divide-y divide-[#efeee8] overflow-hidden">
                  {monthlyRows.map((r) => {
                    const roll = r.incomingRolloverCents || 0;
                    const avail = r.availableCents || 0;
                    const spent = r.spentCents || 0;
                    const limit = r.limitCents || 0;
                    const isNegativeRoll = roll < 0;

                    const isOver = includeRollover
                      ? (avail <= 0 || spent > avail)
                      : (limit > 0 ? spent > limit : spent > 0);

                    const barPct = includeRollover
                      ? (avail <= 0
                          ? (spent > 0 || roll < 0 ? 100 : 0)
                          : Math.min(100, Math.max(0, (spent / avail) * 100)))
                      : (limit <= 0
                          ? (spent > 0 ? 100 : 0)
                          : Math.min(100, Math.max(0, (spent / limit) * 100)));

                    const dotColor = colorForCat(r.categoryKey);
                    const isSelected = selectedBudget && selectedBudget.budgetId === r.budgetId;
                    const remainingThisMonth = limit - spent;

                    return (
                      <div
                        key={r.budgetId}
                        className={`p-4 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#f1f6f3]' : 'hover:bg-[#fafaf7]'
                        }`}
                        onClick={() => handleRowClick(r)}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {r.emoji ? (
                              <span className="text-lg leading-none shrink-0">{r.emoji}</span>
                            ) : (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: dotColor }}
                              />
                            )}
                            <span className="font-semibold text-[14px] text-[#18221b] truncate">
                              {r.label}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right">
                              {includeRollover ? (
                                <>
                                  <div
                                    className={`font-mono-num text-xs font-bold ${
                                      isNegativeRoll ? 'text-[#c43c29]' : 'text-[#18221b]'
                                    }`}
                                  >
                                    {roll >= 0 ? `+${fmtCents(roll)}` : `-${fmtCents(Math.abs(roll))}`} Rollover
                                  </div>
                                  <div className="font-mono-num text-[11px] text-[#6f746d] mt-0.5">
                                    {fmtCents(spent)} spent · {avail < 0 ? `-${fmtCents(Math.abs(avail))}` : fmtCents(avail)} available
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div
                                    className={`font-mono-num text-xs font-bold ${
                                      isOver ? 'text-[#c43c29]' : 'text-[#18221b]'
                                    }`}
                                  >
                                    {fmtCents(spent)} spent
                                  </div>
                                  <div className="font-mono-num text-[11px] text-[#6f746d] mt-0.5">
                                    {remainingThisMonth >= 0
                                      ? `${fmtCents(remainingThisMonth)} left of ${fmtCents(limit)}`
                                      : `${fmtCents(Math.abs(remainingThisMonth))} over ${fmtCents(limit)}`}
                                  </div>
                                </>
                              )}
                            </div>
                            <button
                              className="icon-btn-bordered"
                              aria-label={`Edit ${r.label} budget`}
                              title="Edit budget"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRowDialog(r);
                              }}
                            >
                              <PencilIcon />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 h-1.5 rounded-full bg-[#efefea] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: isOver ? '#c43c29' : dotColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Summary card: Total rollover or This month's net budget */}
              {includeRollover ? (
                <div className="bg-white border border-[#e6e5de] rounded-xl px-4 py-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-[#18221b]">Total rollover</span>
                    <span className="text-[11px] text-[#6f746d] ml-1.5 hidden sm:inline">
                      (accumulated from prior months)
                    </span>
                  </div>
                  <span
                    className={`font-mono-num text-xs font-bold ${
                      totalRolloverCents < 0 ? 'text-[#c43c29]' : 'text-[#18221b]'
                    }`}
                  >
                    {totalRolloverCents >= 0
                      ? `+${fmtCents(totalRolloverCents)}`
                      : `-${fmtCents(Math.abs(totalRolloverCents))}`}
                  </span>
                </div>
              ) : (
                <div className="bg-white border border-[#e6e5de] rounded-xl px-4 py-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-[#18221b]">This month's net budget</span>
                    <span className="text-[11px] text-[#6f746d] ml-1.5 font-mono-num hidden sm:inline">
                      ({fmtCents(totalMonthlySpentCents)} spent of {fmtCents(totalMonthlyLimitCents)})
                    </span>
                  </div>
                  <span
                    className={`font-mono-num text-xs font-bold ${
                      totalMonthlyDiffCents < 0 ? 'text-[#c43c29]' : 'text-[#185d3b]'
                    }`}
                  >
                    {totalMonthlyDiffCents >= 0
                      ? `${fmtCents(totalMonthlyDiffCents)} left`
                      : `-${fmtCents(Math.abs(totalMonthlyDiffCents))} over`}
                  </span>
                </div>
              )}
            </div>

            {/* Annual Budgets Section */}
            <div className="flex flex-col gap-2.5 mt-2">
              <div className="flex items-center justify-between px-0.5">
                <div>
                  <div className="text-[15px] font-semibold text-[#18221b]">Annual budgets</div>
                  <div className="text-xs text-[#6f746d]">
                    {annualMonthOnly
                      ? `Showing ${monthLabel(month)} spending only`
                      : 'Spending progress resets each year'}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div
                    className="flex items-center gap-2 cursor-pointer select-none bg-white border border-[#e6e5de] px-2.5 py-1 rounded-xl shadow-2xs hover:bg-[#fafaf7] transition-colors"
                    onClick={toggleAnnualMonthOnly}
                    title={
                      annualMonthOnly
                        ? 'Showing current month only: click to view full year accumulated'
                        : 'Showing full year accumulated: click to view current month only'
                    }
                  >
                    <span className="text-xs font-semibold text-[#18221b]">This month</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={annualMonthOnly}
                      aria-label="Toggle annual budget month-only view"
                      className={`switch ${annualMonthOnly ? 'on' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleAnnualMonthOnly();
                      }}
                    >
                      <span className="knob" />
                    </button>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-[#555a54]">{annualRows.length}</span>
                </div>
              </div>

              {annualRows.length === 0 ? (
                <div className="state-note">No annual budgets configured.</div>
              ) : (
                <div className="bg-white border border-[#e6e5de] rounded-xl divide-y divide-[#efeee8] overflow-hidden">
                  {annualRows.map((r) => {
                    const spent = r.spentCents || 0;
                    const monthSpent = r.monthSpentCents || 0;
                    const limit = r.limitCents || 0;
                    const isOver = limit > 0 && spent > limit;
                    const displaySpent = annualMonthOnly ? monthSpent : spent;
                    const barPct = limit > 0 ? Math.min(100, Math.max(0, (displaySpent / limit) * 100)) : 0;
                    const dotColor = colorForCat(r.categoryKey);
                    const isSelected = selectedBudget && selectedBudget.budgetId === r.budgetId;

                    return (
                      <div
                        key={r.budgetId}
                        className={`p-4 transition-colors cursor-pointer ${
                          isSelected ? 'bg-[#f1f6f3]' : 'hover:bg-[#fafaf7]'
                        }`}
                        onClick={() => handleRowClick(r)}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {r.emoji ? (
                              <span className="text-lg leading-none shrink-0">{r.emoji}</span>
                            ) : (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: dotColor }}
                              />
                            )}
                            <span className="font-semibold text-[14px] text-[#18221b] truncate">
                              {r.label}
                            </span>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right">
                              {annualMonthOnly ? (
                                <>
                                  <div className="font-mono-num text-xs font-bold text-[#18221b]">
                                    {fmtCents(monthSpent)} spent
                                  </div>
                                  <div className="font-mono-num text-[11px] text-[#6f746d] mt-0.5">
                                    {limit - spent >= 0
                                      ? `${fmtCents(limit - spent)} left of ${fmtCents(limit)} annual`
                                      : `${fmtCents(spent - limit)} over ${fmtCents(limit)} annual`}
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div className={`font-mono-num text-xs font-bold ${isOver ? 'text-[#c43c29]' : 'text-[#18221b]'}`}>
                                    {fmtCents(spent)} spent
                                  </div>
                                  <div className="font-mono-num text-[11px] text-[#6f746d] mt-0.5">
                                    {limit - spent >= 0
                                      ? `${fmtCents(limit - spent)} left of ${fmtCents(limit)}`
                                      : `${fmtCents(spent - limit)} over ${fmtCents(limit)}`}
                                  </div>
                                </>
                              )}
                            </div>
                            <button
                              className="icon-btn-bordered"
                              aria-label={`Edit ${r.label} budget`}
                              title="Edit budget"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRowDialog(r);
                              }}
                            >
                              <PencilIcon />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 h-1.5 rounded-full bg-[#efefea] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: isOver ? '#c43c29' : dotColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Summary card when This month is active */}
              {annualMonthOnly && annualRows.length > 0 && (
                <div className="bg-white border border-[#e6e5de] rounded-xl px-4 py-3.5 flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-[#18221b]">Annual categories this month</span>
                    <span className="text-[11px] text-[#6f746d] ml-1.5 font-mono-num hidden sm:inline">
                      ({monthLabel(month)})
                    </span>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-[#18221b]">
                    {fmtCents(totalAnnualMonthSpentCents)} spent
                  </span>
                </div>
              )}
            </div>

            {/* Unbudgeted Card */}
            <div
              className={`bg-white border border-[#e6e5de] rounded-xl px-4 py-3.5 flex items-center justify-between cursor-pointer transition-colors mt-1 ${
                selectedBudget?.isUnbudgeted ? 'bg-[#f1f6f3] !border-[#185d3b]/40' : 'hover:bg-[#fafaf7]'
              }`}
              onClick={handleUnbudgetedClick}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#eaf1ec] text-[#185d3b] font-mono-num font-bold flex items-center justify-center text-sm shrink-0">
                  Σ
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#18221b]">Unbudgeted</div>
                  <div className="text-[11px] text-[#6f746d] truncate">
                    Spending in categories without a budget · Year to date
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-num text-xs font-bold text-[#18221b]">
                  {fmtCents(data ? data.unbudgetedYtdCents : 0)}
                </span>
                <span className="text-[#9ca19a]">
                  <ChevronRightIcon className="w-4 h-4" />
                </span>
              </div>
            </div>

            {/* Bottom 2 Category Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                className="btn btn-soft"
                onClick={() => setTab('settings')}
              >
                Manage categories
              </button>
              <button
                className="btn btn-soft"
                onClick={() => setAddCatOpen(true)}
              >
                Add a custom category
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Side Panel (md and up) */}
      {selectedBudget && isDesktop && (
        <aside className="flex flex-col sticky top-8 w-full bg-white border border-[#e6e5de] rounded-2xl shadow-sm overflow-hidden max-h-[calc(100vh-7rem)]">
          <div className="px-5 pt-4 pb-3 border-b border-[#efeee8] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {selectedBudget.emoji && (
                <span className="text-lg leading-none shrink-0">{selectedBudget.emoji}</span>
              )}
              <h3 className="m-0 text-base font-semibold text-[#18221b] truncate">
                {selectedBudget.label}
              </h3>
              <span className={`pill ${selectedBudget.isIncome ? '!bg-[#e6f4ea] !text-[#137333] !border-[#a8dab5]' : ''}`}>
                {selectedBudget.isIncome ? 'income' : selectedBudget.isUnbudgeted ? 'ytd' : selectedBudget.period}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {!selectedBudget.isUnbudgeted && !selectedBudget.isIncome && (
                <button
                  className="icon-btn-bordered"
                  title="Edit budget limit"
                  aria-label="Edit budget limit"
                  onClick={() => setRowDialog(selectedBudget)}
                >
                  <PencilIcon />
                </button>
              )}
              <button
                className="icon-btn"
                title="Close panel"
                aria-label="Close panel"
                onClick={() => setSelectedBudget(null)}
              >
                <CloseIcon />
              </button>
            </div>
          </div>

          <div className="px-5 py-3 bg-[#fafaf7] border-b border-[#efeee8] flex items-center justify-between gap-2 text-xs">
            <div>
              <div className="text-[#6f746d]">
                {selectedBudget.isIncome
                  ? monthLabel(month)
                  : selectedBudget.isUnbudgeted
                  ? month < curMonth
                    ? `Jan 1 – ${new Date(Number(viewedYear), viewedMonNum - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' })}`
                    : 'Year to date'
                  : selectedBudget.period === 'annual'
                  ? (annualMonthOnly ? monthLabel(month) : `Year to date (${viewedYear})`)
                  : monthLabel(month)}
              </div>
              <div className="font-mono-num font-bold mt-0.5">
                {selectedBudget.isIncome ? (
                  <span className="text-[#185d3b]">+{fmtCents(selectedBudget.spentCents)} income</span>
                ) : selectedBudget.isUnbudgeted ? (
                  <span className="text-[#18221b]">{fmtCents(selectedBudget.spentCents)} spent</span>
                ) : selectedBudget.period === 'annual' && annualMonthOnly ? (
                  <span className="text-[#18221b]">{fmtCents(selectedBudget.monthSpentCents || 0)} spent this month · {fmtCents(selectedBudget.limitCents)} annual limit</span>
                ) : includeRollover && selectedBudget.period === 'monthly' ? (
                  <span className="text-[#18221b]">{fmtCents(selectedBudget.spentCents)} spent of {fmtCents(selectedBudget.limitCents)}{
                    typeof selectedBudget.incomingRolloverCents === 'number'
                      ? ` · ${(selectedBudget.availableCents || 0) < 0 ? '-' : ''}${fmtCents(Math.abs(selectedBudget.availableCents || 0))} avail.`
                      : ''
                  }</span>
                ) : (
                  <span className="text-[#18221b]">{fmtCents(selectedBudget.spentCents)} spent of {fmtCents(selectedBudget.limitCents)}</span>
                )}
              </div>
            </div>
            <button
              className="text-action !text-xs shrink-0"
              onClick={() => openSelectedInTransactions(selectedBudget)}
            >
              Open in Transactions →
            </button>
          </div>

          {/* Historical Spending / Income Chart */}
          <div className="px-5 py-3.5 border-b border-[#efeee8] bg-white">
            <BudgetHistoryChart
              categoryKey={selectedBudget.categoryKey}
              isUnbudgeted={selectedBudget.isUnbudgeted}
              isIncome={selectedBudget.isIncome}
              title={selectedBudget.isIncome ? 'Historical income' : 'Historical spending'}
              period={selectedBudget.period}
              limitCents={selectedBudget.limitCents}
              selectedMonth={month}
              onSelectMonth={(m) => setMonth(m)}
              refreshTick={refreshTick}
            />
          </div>

          <div className="p-3 overflow-y-auto flex-1">
            <TransactionList transactions={sideTxs} loading={sideLoading} compact />
          </div>
        </aside>
      )}

      {/* Mobile / Phone Popup Modal (below md) */}
      {selectedBudget && !isDesktop && (
        <Dialog
          wide
          title={`${selectedBudget.emoji ? selectedBudget.emoji + ' ' : ''}${selectedBudget.label} — ${
            selectedBudget.isIncome
              ? '+' + fmtCents(selectedBudget.spentCents) + ' income'
              : fmtCents(
                  annualMonthOnly && selectedBudget.period === 'annual'
                    ? selectedBudget.monthSpentCents || 0
                    : selectedBudget.spentCents
                ) + ' spent'
          }`}
          onClose={() => setSelectedBudget(null)}
        >
          <div className="flex items-center justify-between text-xs text-[#6f746d] mb-2">
            <span>
              {selectedBudget.isIncome
                ? monthLabel(month)
                : selectedBudget.isUnbudgeted
                ? month < curMonth
                  ? `Jan 1 – ${new Date(Number(viewedYear), viewedMonNum - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' })}`
                  : 'Year to date'
                : selectedBudget.period === 'annual'
                ? (annualMonthOnly ? monthLabel(month) : `Year to date (${viewedYear})`)
                : monthLabel(month)}
            </span>
            <button
              className="text-action !text-xs"
              onClick={() => openSelectedInTransactions(selectedBudget)}
            >
              Open in Transactions →
            </button>
          </div>
          <div className="mb-4">
            <BudgetHistoryChart
              categoryKey={selectedBudget.categoryKey}
              isUnbudgeted={selectedBudget.isUnbudgeted}
              isIncome={selectedBudget.isIncome}
              title={selectedBudget.isIncome ? 'Historical income' : 'Historical spending'}
              period={selectedBudget.period}
              limitCents={selectedBudget.limitCents}
              selectedMonth={month}
              onSelectMonth={(m) => setMonth(m)}
              refreshTick={refreshTick}
            />
          </div>
          <TransactionList transactions={sideTxs} loading={sideLoading} compact />
        </Dialog>
      )}

      {rowDialog && (
        <BudgetRowDialog
          row={rowDialog}
          month={month}
          onClose={() => setRowDialog(null)}
          onChanged={() => { setRowDialog(null); refreshAll(); load(); }}
        />
      )}
      {addOpen && (
        <AddBudgetDialog
          budgetedKeys={new Set(rows.map((r) => r.categoryKey))}
          onClose={() => setAddOpen(false)}
          onChanged={() => { setAddOpen(false); refreshAll(); load(); }}
        />
      )}
      {addCatOpen && (
        <QuickAddCategoryDialog
          onClose={() => setAddCatOpen(false)}
          onSaved={() => { setAddCatOpen(false); refreshAll(); load(); }}
        />
      )}
    </div>
  );
}

function BudgetRowDialog({ row, month, onClose, onChanged }) {
  const { setTab } = useApp();
  const [limit, setLimit] = useState((row.limitCents / 100).toFixed(2));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  async function saveLimit() {
    setSaving(true);
    setError('');
    try {
      await endpoints.updateBudget(row.budgetId, { limitCents: Math.round(parseFloat(limit) * 100) });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function del() {
    setSaving(true);
    setError('');
    try {
      await endpoints.deleteBudget(row.budgetId);
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  function goToSpending() {
    setTab('transactions', {
      dateMode: 'custom',
      start: monthStartISO(month),
      end: monthEndISO(month),
      categoryKey: row.categoryKey,
    });
    onClose();
  }

  return (
    <Dialog title={`${row.emoji || ''} ${row.label}`} onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      <div className="form-grid">
        <label className="sm:col-span-2">
          {row.period === 'annual' ? 'Annual limit ($)' : 'Monthly limit ($)'}
          <input type="number" step="0.01" min="0" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
      </div>
      <div className="dialog-actions col">
        <button className="btn btn-primary" disabled={saving} onClick={saveLimit}>
          {saving ? 'Saving…' : 'Save limit'}
        </button>
        <button className="btn" onClick={goToSpending}>View transactions →</button>
        {confirmingDelete ? (
          <div className="confirm-row">
            <span>Delete this budget?</span>
            <button className="btn btn-danger btn-sm" disabled={saving} onClick={del}>Yes, delete</button>
            <button className="btn btn-sm" onClick={() => setConfirmingDelete(false)}>Cancel</button>
          </div>
        ) : (
          <button className="btn btn-danger" onClick={() => setConfirmingDelete(true)}>Delete budget</button>
        )}
      </div>
    </Dialog>
  );
}

const NON_BUDGETABLE_KEYS = new Set(['transfers', 'income', 'refund']);

function AddBudgetDialog({ budgetedKeys, onClose, onChanged }) {
  const { categories } = useApp();
  const [categoryKey, setCategoryKey] = useState('');
  const [period, setPeriod] = useState('monthly');
  const [limit, setLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const availableCategories = (categories || []).filter(
    (c) => (!budgetedKeys || !budgetedKeys.has(c.key)) && !NON_BUDGETABLE_KEYS.has(c.key)
  );

  async function create() {
    if (!categoryKey || !limit) {
      setError('Choose a category and a limit.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await endpoints.createBudget({
        categoryKey,
        period,
        limitCents: Math.round(parseFloat(limit) * 100),
      });
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title="Set a budget" onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      {availableCategories.length === 0 ? (
        <div className="state-note">
          All spending categories already have a budget configured. Add a custom category first to set another budget.
        </div>
      ) : (
        <div className="form-grid">
          <label>
            Category
            <select value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)}>
              <option value="">Select…</option>
              {availableCategories.map((c) => (
                <option key={c.key} value={c.key}>{c.emoji ? `${c.emoji} ` : ''}{c.label}</option>
              ))}
            </select>
          </label>
          <label>
            Period
            <select value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="monthly">Monthly</option>
              <option value="annual">Annual</option>
            </select>
          </label>
          <label className="sm:col-span-2">
            Limit ($)
            <input type="number" step="0.01" min="0" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="0.00" />
          </label>
        </div>
      )}
      <div className="dialog-actions">
        {availableCategories.length > 0 && (
          <button className="btn btn-primary" disabled={saving} onClick={create}>
            {saving ? 'Saving…' : 'Set budget'}
          </button>
        )}
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Dialog>
  );
}

function QuickAddCategoryDialog({ onClose, onSaved }) {
  const [label, setLabel] = useState('');
  const [emoji, setEmoji] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function slugify(s) {
    return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
  }

  async function save() {
    if (!label.trim()) { setError('Category name is required.'); return; }
    setSaving(true);
    setError('');
    try {
      await endpoints.createCategory({
        key: slugify(label),
        label: label.trim(),
        emoji: emoji.trim() || '🏷️',
      });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog title="Add a custom category" onClose={onClose}>
      {error && <div className="state-note error">{error}</div>}
      <div className="form-grid">
        <label>
          Category name
          <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Subscriptions" />
        </label>
        <label>
          Emoji
          <input type="text" value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="🏷️" maxLength={4} />
        </label>
      </div>
      <div className="dialog-actions">
        <button className="btn btn-primary" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : 'Create category'}
        </button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Dialog>
  );
}
