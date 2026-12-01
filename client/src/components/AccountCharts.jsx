import React, { useMemo, useState } from 'react';
import { addMonths, currentMonthKey, fmtCents, monthLabel } from '../lib/format.js';

export const CATEGORY_COLORS = {
  shopping: '#e06d53',      // Warm Coral
  dining: '#f59e0b',        // Amber
  groceries: '#10b981',     // Emerald
  travel: '#06b6d4',        // Cyan
  transport: '#3b82f6',     // Blue
  health: '#ec4899',        // Rose/Pink
  entertainment: '#8b5cf6', // Violet
  housing: '#6366f1',       // Indigo
  bills: '#14b8a6',         // Teal
  utilities: '#f97316',     // Orange
  insurance: '#64748b',     // Slate
  pets: '#a855f7',          // Purple
  education: '#84cc16',     // Lime
  gifts: '#d946ef',         // Fuchsia
  income: '#10b981',        // Green
  refund: '#14b8a6',        // Teal
  transfers: '#6366f1',     // Indigo
  other: '#94a3b8',         // Muted Gray
};

const COLOR_PALETTE = [
  '#e06d53', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6',
  '#ec4899', '#8b5cf6', '#6366f1', '#14b8a6', '#f97316',
  '#84cc16', '#d946ef', '#a855f7', '#64748b',
];

export function getCategoryColor(key, index = 0) {
  if (key && CATEGORY_COLORS[key]) return CATEGORY_COLORS[key];
  return COLOR_PALETTE[index % COLOR_PALETTE.length];
}

function getShortMonth(ym) {
  if (!ym || !ym.includes('-')) return ym || '';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleString('en-US', { month: 'short' });
}

export default function AccountCharts({
  transactions = [],
  categories = [],
  selectedMonth,
  onSelectMonth,
  selectedCategory,
  onSelectCategory,
  compact = false,
}) {
  const [viewMode, setViewMode] = useState('both'); // 'monthly' | 'category' | 'both'
  const [excludeTransfers, setExcludeTransfers] = useState(true);
  const [monthlyHoverIdx, setMonthlyHoverIdx] = useState(null);
  const [categoryHoverKey, setCategoryHoverKey] = useState(null);

  const catMap = useMemo(() => {
    return new Map((categories || []).map((c) => [c.key, c]));
  }, [categories]);

  // Filter spending transactions (exclude transfers, income, and linked refunds)
  const chartTxs = useMemo(() => {
    if (!transactions || transactions.length === 0) return [];
    // Exclude linked refund transactions from chart calculations
    const nonRefunded = transactions.filter((t) => !t.refundLinkId);
    if (!excludeTransfers) return nonRefunded;
    const filtered = nonRefunded.filter(
      (t) => t.categoryKey !== 'transfers' && t.categoryKey !== 'income'
    );
    // If account has only transfers/income, gracefully show all so user isn't stuck with empty chart
    return filtered.length > 0 ? filtered : nonRefunded;
  }, [transactions, excludeTransfers]);

  // 1. Calculate Monthly Breakdown (6-month sequence)
  const monthlyData = useMemo(() => {
    if (chartTxs.length === 0) return null;

    // Determine latest month in dataset or current month
    const curMonth = currentMonthKey();
    let maxTxMonth = curMonth;
    for (const t of chartTxs) {
      if (t.date && t.date.slice(0, 7) > maxTxMonth) {
        maxTxMonth = t.date.slice(0, 7);
      }
    }
    const endMonth = maxTxMonth >= curMonth ? maxTxMonth : curMonth;

    // Generate 6-month sequence ending at endMonth
    const monthKeys = [];
    for (let i = 5; i >= 0; i--) {
      monthKeys.push(addMonths(endMonth, -i));
    }

    // Aggregate net spending per month
    const monthTotals = new Map(monthKeys.map((k) => [k, 0]));
    for (const t of chartTxs) {
      const ym = t.date ? t.date.slice(0, 7) : null;
      if (ym && monthTotals.has(ym)) {
        const amt = t.kind === 'expense' ? t.amountCents : -t.amountCents;
        monthTotals.set(ym, monthTotals.get(ym) + amt);
      }
    }

    const items = monthKeys.map((mk) => {
      const rawCents = monthTotals.get(mk) || 0;
      const spentCents = Math.max(0, rawCents);
      const isRefundNet = rawCents < 0;
      const [yStr, mStr] = mk.split('-');
      const d = new Date(Number(yStr), Number(mStr) - 1, 1);
      const short = d.toLocaleString('en-US', { month: 'short' });
      const full = d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      return {
        month: mk,
        spentCents,
        rawCents,
        isRefundNet,
        short,
        full,
      };
    });

    const activeMonths = items.filter((it) => it.spentCents > 0);
    const totalSpent = items.reduce((s, it) => s + it.spentCents, 0);
    const avgSpent = activeMonths.length > 0 ? Math.round(totalSpent / activeMonths.length) : 0;
    const maxSpent = Math.max(...items.map((it) => it.spentCents), 1000);

    // Chart layout
    const W = 360;
    const H = 120;
    const padL = 36;
    const padR = 12;
    const padTop = 14;
    const padBottom = 24;
    const plotW = W - padL - padR;
    const plotH = H - padTop - padBottom;
    const yMax = Math.ceil(maxSpent * 1.18);
    const slotW = plotW / items.length;
    const barW = Math.min(Math.max(slotW * 0.52, 12), 26);

    const midVal = Math.round(yMax / 2);
    const ticks = [
      { y: padTop + plotH, label: '$0' },
      { y: padTop + plotH - (midVal / yMax) * plotH, label: `$${Math.round(midVal / 100)}` },
    ];

    const refY = avgSpent > 0 ? padTop + plotH - (avgSpent / yMax) * plotH : null;

    const bars = items.map((it, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const hPct = it.spentCents / yMax;
      const barH = it.spentCents > 0 ? Math.max(hPct * plotH, 3) : 2;
      const y = padTop + plotH - barH;
      const isSelected = it.month === selectedMonth;
      return {
        ...it,
        x,
        y,
        cx,
        barW,
        barH,
        isSelected,
      };
    });

    return { W, H, padL, padR, padTop, padBottom, plotW, plotH, ticks, refY, bars, avgSpent, items };
  }, [chartTxs, selectedMonth]);

  // 2. Calculate Category Breakdown (dynamically scoped to selectedMonth if one is active)
  const categoryData = useMemo(() => {
    if (chartTxs.length === 0) return null;

    // Scope to selectedMonth if chosen, otherwise use all transactions in view
    const targetTxs = selectedMonth
      ? chartTxs.filter((t) => t.date && t.date.slice(0, 7) === selectedMonth)
      : chartTxs;

    if (targetTxs.length === 0) {
      return { total: 0, items: [], slices: [] };
    }

    const catTotals = new Map();
    for (const t of targetTxs) {
      const key = t.categoryKey || 'other';
      const amt = t.kind === 'expense' ? t.amountCents : -t.amountCents;
      catTotals.set(key, (catTotals.get(key) || 0) + amt);
    }

    const items = [];
    let grandTotal = 0;
    let idx = 0;
    for (const [key, rawAmt] of catTotals.entries()) {
      const val = Math.max(0, rawAmt);
      if (val > 0) {
        grandTotal += val;
        const cat = catMap.get(key);
        items.push({
          key,
          label: cat?.label || key,
          emoji: cat?.emoji || '•',
          value: val,
          color: getCategoryColor(key, idx++),
        });
      }
    }

    // Sort descending by value
    items.sort((a, b) => b.value - a.value);

    // Calculate Donut Slices
    const radius = 54;
    const strokeWidth = 18;
    const C = 2 * Math.PI * radius;

    let accumulated = 0;
    const slices = items.map((it) => {
      const pct = grandTotal > 0 ? it.value / grandTotal : 0;
      const len = pct * C;
      const gap = items.length > 1 ? 2.5 : 0;
      const dashLen = Math.max(0, len - gap);
      const dashArray = `${dashLen.toFixed(2)} ${(C - dashLen).toFixed(2)}`;
      const dashOffset = (-accumulated).toFixed(2);
      accumulated += len;

      return {
        ...it,
        pct,
        dashArray,
        dashOffset,
      };
    });

    return { total: grandTotal, items, slices, radius, strokeWidth, C };
  }, [chartTxs, selectedMonth, catMap]);

  if (!monthlyData && !categoryData) {
    return null;
  }

  const activeMonthlyHover =
    monthlyHoverIdx !== null && monthlyData?.bars ? monthlyData.bars[monthlyHoverIdx] : null;

  const activeCategoryHover =
    categoryHoverKey && categoryData?.items
      ? categoryData.items.find((it) => it.key === categoryHoverKey)
      : selectedCategory && categoryData?.items
      ? categoryData.items.find((it) => it.key === selectedCategory)
      : null;

  return (
    <div className="border-b border-[#efeee8] bg-[#fdfdfc] px-4 py-3 text-xs flex flex-col gap-3">
      {/* Top Header Strip with View Controls and Active Filter Pills */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-semibold text-[#18221b] text-xs">Analytics</span>
          {selectedMonth && (
            <button
              onClick={() => onSelectMonth && onSelectMonth(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#e6f4ea] text-[#137333] border border-[#a8dab5] hover:bg-[#d4edd9] transition-colors cursor-pointer"
              title="Click to clear month filter"
            >
              <span>📅 {getShortMonth(selectedMonth)}</span>
              <span className="font-bold ml-0.5">✕</span>
            </button>
          )}
          {selectedCategory && (
            <button
              onClick={() => onSelectCategory && onSelectCategory(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#eef2ef] text-[#185d3b] border border-[#cfe0d4] hover:bg-[#e2ebe4] transition-colors cursor-pointer"
              title="Click to clear category filter"
            >
              <span>{catMap.get(selectedCategory)?.emoji || '•'} {catMap.get(selectedCategory)?.label || selectedCategory}</span>
              <span className="font-bold ml-0.5">✕</span>
            </button>
          )}
        </div>

        {/* View Mode Switcher */}
        <div className="inline-flex items-center bg-[#f0efe9] p-0.5 rounded-lg border border-[#e6e5de]">
          <button
            onClick={() => setViewMode('monthly')}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
              viewMode === 'monthly'
                ? 'bg-white text-[#18221b] shadow-xs font-semibold'
                : 'text-[#6f746d] hover:text-[#18221b]'
            }`}
          >
            Monthly
          </button>
          <button
            onClick={() => setViewMode('category')}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
              viewMode === 'category'
                ? 'bg-white text-[#18221b] shadow-xs font-semibold'
                : 'text-[#6f746d] hover:text-[#18221b]'
            }`}
          >
            Category
          </button>
          <button
            onClick={() => setViewMode('both')}
            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-all cursor-pointer ${
              viewMode === 'both'
                ? 'bg-white text-[#18221b] shadow-xs font-semibold'
                : 'text-[#6f746d] hover:text-[#18221b]'
            }`}
          >
            Both
          </button>
        </div>
      </div>

      {/* 1. Monthly Spending Bar Chart */}
      {(viewMode === 'monthly' || viewMode === 'both') && monthlyData && (
        <div className="flex flex-col gap-1.5 p-2.5 bg-white border border-[#ecebe4] rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-[11px]">
            <div className="text-[#6f746d]">
              {activeMonthlyHover ? (
                <span className="flex items-center gap-1.5">
                  <strong className="text-[#18221b]">{activeMonthlyHover.full}:</strong>
                  {activeMonthlyHover.isRefundNet ? (
                    <span className="font-mono-num font-bold text-[#10b981]">
                      +{fmtCents(Math.abs(activeMonthlyHover.rawCents))} (net refund)
                    </span>
                  ) : (
                    <span className="font-mono-num font-bold text-[#185d3b]">
                      {fmtCents(activeMonthlyHover.spentCents)}
                    </span>
                  )}
                </span>
              ) : selectedMonth ? (
                <span>
                  Filtering by <strong className="text-[#18221b]">{monthLabel(selectedMonth)}</strong>{' '}
                  <span className="text-[#8d918b]">(click bar to toggle)</span>
                </span>
              ) : (
                <span>
                  Monthly spending · <span className="text-[#8d918b]">6 months</span>
                </span>
              )}
            </div>
            {monthlyData.avgSpent > 0 && (
              <div className="text-[11px] text-[#6f746d]">
                Avg: <strong className="font-mono-num text-[#18221b]">{fmtCents(monthlyData.avgSpent)}</strong>/mo
              </div>
            )}
          </div>

          <div className="w-full relative select-none">
            <svg
              viewBox={`0 0 ${monthlyData.W} ${monthlyData.H}`}
              className="w-full h-auto overflow-visible block"
              onMouseLeave={() => setMonthlyHoverIdx(null)}
            >
              {/* Grid Ticks */}
              {monthlyData.ticks.map((t, i) => (
                <g key={i}>
                  <text
                    x={monthlyData.padL - 6}
                    y={t.y + 3}
                    textAnchor="end"
                    className="font-mono-num fill-[#8d918b] text-[9px]"
                  >
                    {t.label}
                  </text>
                  <line
                    x1={monthlyData.padL}
                    x2={monthlyData.W - monthlyData.padR}
                    y1={t.y}
                    y2={t.y}
                    stroke="#efeee8"
                    strokeWidth="1"
                  />
                </g>
              ))}

              {/* Average spending reference line */}
              {monthlyData.refY !== null && (
                <g>
                  <line
                    x1={monthlyData.padL}
                    x2={monthlyData.W - monthlyData.padR}
                    y1={monthlyData.refY}
                    y2={monthlyData.refY}
                    stroke="#b8862d"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    opacity="0.8"
                  />
                  <text
                    x={monthlyData.W - monthlyData.padR}
                    y={Math.max(monthlyData.refY - 3, 10)}
                    textAnchor="end"
                    className="font-mono-num fill-[#9c6f21] text-[8.5px] font-semibold"
                  >
                    avg {fmtCents(monthlyData.avgSpent)}
                  </text>
                </g>
              )}

              {/* Monthly Bars */}
              {monthlyData.bars.map((b, i) => {
                const isHovered = monthlyHoverIdx === i;
                const isSelected = b.isSelected;
                const barFill = isSelected ? '#18221b' : isHovered ? '#185d3b' : '#2e7d32';

                return (
                  <g
                    key={b.month}
                    className="cursor-pointer"
                    onMouseEnter={() => setMonthlyHoverIdx(i)}
                    onClick={() => onSelectMonth && onSelectMonth(isSelected ? null : b.month)}
                  >
                    {/* Hover expander target */}
                    <rect
                      x={b.x - 4}
                      y={monthlyData.padTop}
                      width={b.barW + 8}
                      height={monthlyData.plotH + 20}
                      fill="transparent"
                    />

                    {/* Active/Hover Background highlight */}
                    {(isSelected || isHovered) && (
                      <rect
                        x={b.x - 3}
                        y={monthlyData.padTop}
                        width={b.barW + 6}
                        height={monthlyData.plotH}
                        rx="4"
                        fill={isSelected ? '#18221b' : '#185d3b'}
                        fillOpacity={isSelected ? 0.08 : 0.05}
                      />
                    )}

                    {/* Bar */}
                    <rect
                      x={b.x}
                      y={b.y}
                      width={b.barW}
                      height={b.barH}
                      rx="3"
                      fill={barFill}
                      fillOpacity={isSelected ? 1 : isHovered ? 0.95 : 0.75}
                      stroke={isSelected ? '#18221b' : 'none'}
                      strokeWidth={isSelected ? 1.5 : 0}
                      className="transition-all duration-200"
                    />

                    {/* Month Label */}
                    <text
                      x={b.cx}
                      y={monthlyData.H - 7}
                      textAnchor="middle"
                      className={`font-mono-num text-[9.5px] ${
                        isSelected
                          ? 'fill-[#18221b] font-bold'
                          : isHovered
                          ? 'fill-[#185d3b] font-semibold'
                          : 'fill-[#6f746d]'
                      }`}
                    >
                      {b.short}
                    </text>

                    {/* Active indicator dot under selected month */}
                    {isSelected && (
                      <circle cx={b.cx} cy={monthlyData.H - 1} r="1.8" fill="#18221b" />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* 2. Category Breakdown Donut Chart & Interactive Legend */}
      {(viewMode === 'category' || viewMode === 'both') && categoryData && (
        <div className="flex flex-col gap-2 p-2.5 bg-white border border-[#ecebe4] rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-[11px] text-[#6f746d]">
            <span className="font-semibold text-[#18221b]">
              Category breakdown {selectedMonth ? `(${getShortMonth(selectedMonth)})` : '(All Time)'}
            </span>
            <span className="font-mono-num font-semibold text-[#18221b]">
              {fmtCents(categoryData.total)}
            </span>
          </div>

          {categoryData.items.length === 0 ? (
            <div className="py-4 text-center text-xs text-[#8d918b]">
              No categorized spending {selectedMonth ? `in ${monthLabel(selectedMonth)}` : ''}.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
              {/* Donut Chart SVG */}
              <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
                <svg
                  viewBox="0 0 140 140"
                  className="w-full h-full overflow-visible"
                  onMouseLeave={() => setCategoryHoverKey(null)}
                >
                  {/* Base Track */}
                  <circle
                    cx="70"
                    cy="70"
                    r={categoryData.radius}
                    fill="none"
                    stroke="#f0efe9"
                    strokeWidth={categoryData.strokeWidth}
                  />

                  {/* Slices */}
                  <g transform="rotate(-90 70 70)">
                    {categoryData.slices.map((s) => {
                      const isHovered = categoryHoverKey === s.key;
                      const isSelected = selectedCategory === s.key;
                      const strokeW = isHovered ? 23 : isSelected ? 22 : categoryData.strokeWidth;
                      const opacity =
                        selectedCategory && !isSelected && !isHovered
                          ? 0.35
                          : isHovered || isSelected
                          ? 1
                          : 0.88;

                      return (
                        <circle
                          key={s.key}
                          cx="70"
                          cy="70"
                          r={categoryData.radius}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={strokeW}
                          strokeDasharray={s.dashArray}
                          strokeDashoffset={s.dashOffset}
                          opacity={opacity}
                          className="transition-all duration-200 cursor-pointer"
                          onMouseEnter={() => setCategoryHoverKey(s.key)}
                          onClick={() =>
                            onSelectCategory &&
                            onSelectCategory(selectedCategory === s.key ? null : s.key)
                          }
                        >
                          <title>{`${s.label}: ${fmtCents(s.value)} (${Math.round(s.pct * 100)}%)`}</title>
                        </circle>
                      );
                    })}
                  </g>

                  {/* Center Content */}
                  {activeCategoryHover ? (
                    <g className="transition-all duration-200">
                      <text
                        x="70"
                        y="58"
                        textAnchor="middle"
                        className="text-[11px] font-semibold fill-[#18221b]"
                      >
                        {activeCategoryHover.emoji} {activeCategoryHover.label.length > 11 ? activeCategoryHover.label.slice(0, 10) + '…' : activeCategoryHover.label}
                      </text>
                      <text
                        x="70"
                        y="74"
                        textAnchor="middle"
                        className="font-mono-num font-bold text-[12px] fill-[#18221b]"
                      >
                        {fmtCents(activeCategoryHover.value)}
                      </text>
                      <text
                        x="70"
                        y="88"
                        textAnchor="middle"
                        className="font-mono-num font-semibold text-[10px]"
                        fill={activeCategoryHover.color}
                      >
                        {categoryData.total > 0
                          ? `${Math.round((activeCategoryHover.value / categoryData.total) * 100)}%`
                          : ''}
                      </text>
                    </g>
                  ) : (
                    <g className="transition-all duration-200">
                      <text
                        x="70"
                        y="60"
                        textAnchor="middle"
                        className="text-[9.5px] uppercase tracking-wider font-medium fill-[#8d918b]"
                      >
                        Total
                      </text>
                      <text
                        x="70"
                        y="76"
                        textAnchor="middle"
                        className="font-mono-num font-bold text-[12px] fill-[#18221b]"
                      >
                        {fmtCents(categoryData.total)}
                      </text>
                      <text
                        x="70"
                        y="89"
                        textAnchor="middle"
                        className="text-[9.5px] fill-[#8d918b]"
                      >
                        {categoryData.items.length} {categoryData.items.length === 1 ? 'cat' : 'cats'}
                      </text>
                    </g>
                  )}
                </svg>
              </div>

              {/* Category Legend & Percentage List */}
              <div className="flex-1 min-w-0 flex flex-col gap-1 w-full max-h-44 overflow-y-auto pr-1">
                {categoryData.items.map((it) => {
                  const isHovered = categoryHoverKey === it.key;
                  const isSelected = selectedCategory === it.key;
                  const sharePct =
                    categoryData.total > 0 ? Math.round((it.value / categoryData.total) * 100) : 0;

                  return (
                    <div
                      key={it.key}
                      onMouseEnter={() => setCategoryHoverKey(it.key)}
                      onMouseLeave={() => setCategoryHoverKey(null)}
                      onClick={() =>
                        onSelectCategory &&
                        onSelectCategory(selectedCategory === it.key ? null : it.key)
                      }
                      className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#eef2ef] text-[#185d3b] font-semibold ring-1 ring-[#a8dab5]'
                          : isHovered
                          ? 'bg-[#f7f6f2] text-[#18221b]'
                          : 'hover:bg-[#fafaf7] text-[#555a54]'
                      }`}
                      title={`Filter by ${it.label}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: it.color }}
                        />
                        <span className="truncate text-[11px]">{it.emoji} {it.label}</span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Mini progress bar */}
                        <div className="w-12 h-1.5 bg-[#ecebe4] rounded-full overflow-hidden hidden sm:block">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${sharePct}%`,
                              backgroundColor: it.color,
                            }}
                          />
                        </div>
                        <span className="font-mono-num text-[10.5px] w-7 text-right text-[#8d918b]">
                          {sharePct}%
                        </span>
                        <span className="font-mono-num font-semibold text-[11px] text-[#18221b]">
                          {fmtCents(it.value)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
