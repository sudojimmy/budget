import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { endpoints } from '../lib/api.js';
import {
  addMonths, currentMonthKey, fmtCents, monthEndISO, monthLabel, monthStartISO, todayISO,
} from '../lib/format.js';
import BudgetHistoryChart from '../components/BudgetHistoryChart.jsx';

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

export default function Analysis() {
  const { setTab, refreshTick } = useApp();
  const curMonth = currentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState(curMonth);

  const [excludeReimbursable, setExcludeReimbursable] = useState(true);
  const [excludeTransfers, setExcludeTransfers] = useState(true);

  const [spending, setSpending] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const start = monthStartISO(selectedMonth);
      const end = monthEndISO(selectedMonth);
      const params = {
        start,
        end,
        includeReimbursable: excludeReimbursable ? 'false' : 'true',
        excludeFundMovements: excludeTransfers ? 'true' : 'false',
      };

      // 1. Fetch current selected month's category breakdown & total
      const sp = await endpoints.spendingAnalysis(params);
      setSpending(sp);

      // 2. Fetch comparison data
      if (selectedMonth === curMonth) {
        // Current month in progress: compare MTD up to today vs last month up to same day
        const today = new Date();
        const day = today.getDate();
        const thisStart = monthStartISO(curMonth);
        const prevMonthKey = addMonths(curMonth, -1);
        const lastStart = monthStartISO(prevMonthKey);
        const [y, m] = prevMonthKey.split('-').map(Number);
        const lastMonthDays = new Date(y, m, 0).getDate();
        const lastDay = Math.min(day, lastMonthDays);
        const lastEnd = `${prevMonthKey}-${String(lastDay).padStart(2, '0')}`;

        const [thisSp, lastSp] = await Promise.all([
          endpoints.spendingAnalysis({ ...params, start: thisStart, end: todayISO() }),
          endpoints.spendingAnalysis({ ...params, start: lastStart, end: lastEnd }),
        ]);

        const thisTotal = thisSp.totalCents || 0;
        const lastTotal = lastSp.totalCents || 0;
        setComparison({
          isCurrent: true,
          day,
          currentTotal: thisTotal,
          priorTotal: lastTotal,
          delta: thisTotal - lastTotal,
        });
      } else {
        // Historical month: compare full selected month vs full previous month
        const prevMonthKey = addMonths(selectedMonth, -1);
        const prevSp = await endpoints.spendingAnalysis({
          start: monthStartISO(prevMonthKey),
          end: monthEndISO(prevMonthKey),
          includeReimbursable: excludeReimbursable ? 'false' : 'true',
          excludeFundMovements: excludeTransfers ? 'true' : 'false',
        });

        const currentTotal = sp.totalCents || 0;
        const priorTotal = prevSp.totalCents || 0;
        setComparison({
          isCurrent: false,
          priorMonthKey: prevMonthKey,
          currentTotal,
          priorTotal,
          delta: currentTotal - priorTotal,
        });
      }
    } catch (e) {
      setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedMonth, curMonth, excludeReimbursable, excludeTransfers]);

  useEffect(() => {
    // If spending is already loaded, fetch silently so components stay in place without flashing
    load(spending !== null);
  }, [load]);

  useEffect(() => {
    if (refreshTick > 0) load(true);
  }, [refreshTick, load]);

  const byCat = (spending && spending.byCategory) || [];
  const totalAbs = byCat.reduce((s, c) => s + Math.max(0, c.totalCents || 0), 0);
  const maxCat = Math.max(0, ...byCat.map((c) => Math.abs(c.totalCents || 0)));

  return (
    <div className="page">
      <div>
        <div className="kicker">Overview</div>
        <div className="page-head flex-wrap gap-3">
          <h2>Spending overview</h2>
          <div className="flex flex-wrap items-center gap-4">
            <label className="switch-row inline cursor-pointer select-none">
              <span className="text-xs font-medium text-[#555a54]">Exclude reimbursable</span>
              <button
                type="button"
                role="switch"
                aria-checked={excludeReimbursable}
                className={`switch ${excludeReimbursable ? 'on' : ''}`}
                onClick={() => setExcludeReimbursable((v) => !v)}
              >
                <span className="knob" />
              </button>
            </label>
            <label className="switch-row inline cursor-pointer select-none">
              <span className="text-xs font-medium text-[#555a54]">Exclude transfers &amp; income</span>
              <button
                type="button"
                role="switch"
                aria-checked={excludeTransfers}
                className={`switch ${excludeTransfers ? 'on' : ''}`}
                onClick={() => setExcludeTransfers((v) => !v)}
              >
                <span className="knob" />
              </button>
            </label>
          </div>
        </div>
      </div>

      {loading && !spending && <div className="state-note">Loading overview…</div>}
      {error && !spending && <div className="state-note error">Couldn't load analysis: {error}</div>}

      {spending && (
        <>
          {/* Dark Hero Card for Selected Month Spending & Comparison */}
          <div className="bg-[#17211a] text-white rounded-2xl p-5 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">
                  Total spending in {monthLabel(selectedMonth)}
                </div>
                <div className="text-xs text-[#9aa49c] mt-0.5">
                  {monthStartISO(selectedMonth)} – {monthEndISO(selectedMonth)}
                </div>
              </div>
              <div className="font-mono-num text-2xl font-bold tracking-tight text-white">
                {fmtCents(spending ? spending.totalCents : 0)}
              </div>
            </div>

            {comparison && (
              <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-white/10">
                {comparison.isCurrent ? (
                  <>
                    <div>
                      <div className="text-[11px] text-[#9aa49c]">This month (to {ordinal(comparison.day)})</div>
                      <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                        {fmtCents(comparison.currentTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#9aa49c]">Last month (to {ordinal(comparison.day)})</div>
                      <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                        {fmtCents(comparison.priorTotal)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-[#9aa49c]">Pace delta</div>
                      <div
                        className={`font-mono-num text-xs font-bold mt-0.5 ${
                          comparison.delta <= 0 ? 'text-[#34d399]' : 'text-[#f87171]'
                        }`}
                      >
                        {comparison.delta > 0 ? '+' : ''}
                        {fmtCents(comparison.delta)}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-[11px] text-[#9aa49c]">{monthLabel(selectedMonth)}</div>
                      <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                        {fmtCents(comparison.currentTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#9aa49c]">Prior month ({monthLabel(comparison.priorMonthKey).split(' ')[0]})</div>
                      <div className="font-mono-num text-xs font-bold text-white mt-0.5">
                        {fmtCents(comparison.priorTotal)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-[#9aa49c]">Change</div>
                      <div
                        className={`font-mono-num text-xs font-bold mt-0.5 ${
                          comparison.delta <= 0 ? 'text-[#34d399]' : 'text-[#f87171]'
                        }`}
                      >
                        {comparison.delta > 0 ? '+' : ''}
                        {fmtCents(comparison.delta)}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Monthly Spending Bar Chart (Replaces spline curve with BudgetHistoryChart 7-month window) */}
          <section className="card p-4 sm:p-5">
            <BudgetHistoryChart
              title="Spending by month"
              selectedMonth={selectedMonth}
              onSelectMonth={(m) => setSelectedMonth(m)}
              excludeReimbursable={excludeReimbursable}
              excludeFundMovements={excludeTransfers}
              refreshTick={refreshTick}
            />
          </section>

          {/* Spending by Category Card for Selected Month */}
          <section className="card">
            <div className="card-head">
              <div>
                <h3>Spending by category</h3>
                <div className="text-xs text-[#6f746d] mt-0.5">{monthLabel(selectedMonth)}</div>
              </div>
              <span className="font-mono-num text-xs font-bold text-[#6f746d]">
                {byCat.length} {byCat.length === 1 ? 'category' : 'categories'}
              </span>
            </div>
            {byCat.length === 0 && (
              <div className="state-note">No categorized spending for {monthLabel(selectedMonth)}.</div>
            )}
            <div className="flex flex-col divide-y divide-[#efeee8]">
              {byCat.map((c) => {
                const sharePct = totalAbs > 0 && c.totalCents > 0 ? Math.round((c.totalCents / totalAbs) * 100) : 0;
                return (
                  <div
                    key={c.categoryKey || 'uncat'}
                    className="cat-row hover:bg-[#fafaf7] px-2 rounded-lg cursor-pointer transition-colors"
                    onClick={() =>
                      setTab('transactions', {
                        categoryKey: c.categoryKey,
                        dateMode: 'custom',
                        start: monthStartISO(selectedMonth),
                        end: monthEndISO(selectedMonth),
                      })
                    }
                    title={`View ${c.label} transactions in ${monthLabel(selectedMonth)}`}
                  >
                    <div className="cat-label flex items-center gap-2">
                      {c.emoji ? <span>{c.emoji}</span> : <span className="w-2 h-2 rounded-full bg-[#185d3b] shrink-0" />}
                      <span className="truncate">{c.label}</span>
                    </div>
                    <div className="cat-bar">
                      <div
                        className="transition-all duration-300 ease-out"
                        style={{ width: `${maxCat ? (Math.abs(c.totalCents) / maxCat) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="w-10 text-right text-[11px] font-mono-num text-[#6f746d]">{sharePct}%</span>
                    <div className="cat-value">{fmtCents(c.totalCents)}</div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
