import React, { useEffect, useMemo, useState } from 'react';
import { endpoints } from '../lib/api.js';
import { addMonths, currentMonthKey, fmtCents } from '../lib/format.js';

function getShortMonthLabel(ym) {
  if (!ym || typeof ym !== 'string' || !ym.includes('-')) return '';
  const [y, m] = ym.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleString('en-US', { month: 'short' });
}

export default function BudgetHistoryChart({
  categoryKey,
  isUnbudgeted,
  isIncome,
  period,
  limitCents,
  benchmarkCents,
  title,
  selectedMonth,
  onSelectMonth,
  excludeReimbursable = true,
  excludeFundMovements = true,
  refreshTick,
}) {
  const chartTitle = title || (isIncome ? 'Historical income' : 'Historical spending');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [hoverIdx, setHoverIdx] = useState(null);

  // Window logic: current selected month, past 3 months, and forward 3 months (7 months total).
  // If forward months cannot extend past the current calendar month, add more past months
  // so the chart always displays exactly 7 bars.
  const { endMonth, count } = useMemo(() => {
    const curMonth = currentMonthKey();
    const sel = selectedMonth || curMonth;

    let forwardCount = 0;
    for (let f = 1; f <= 3; f++) {
      if (addMonths(sel, f) <= curMonth) {
        forwardCount = f;
      } else {
        break;
      }
    }

    const end = addMonths(sel, forwardCount);
    return { endMonth: end, count: 7 };
  }, [selectedMonth]);

  useEffect(() => {
    let active = true;
    setLoading(true);

    endpoints
      .budgetHistory({
        categoryKey: isUnbudgeted ? undefined : categoryKey,
        isUnbudgeted: isUnbudgeted ? 'true' : undefined,
        isIncome: isIncome ? 'true' : undefined,
        endMonth,
        count,
        includeReimbursable: excludeReimbursable ? 'false' : 'true',
        excludeFundMovements: isIncome ? 'false' : excludeFundMovements ? 'true' : 'false',
      })
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setData(null);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [categoryKey, isUnbudgeted, isIncome, endMonth, count, excludeReimbursable, excludeFundMovements, refreshTick]);

  const history = data?.history || [];

  // Metrics across the period
  const { totalSpent, avgSpent, maxSpentItem, maxMonthLabel, refLimit } = useMemo(() => {
    let tot = 0;
    let maxItem = null;
    for (const h of history) {
      tot += h.spentCents;
      if (!maxItem || h.spentCents > maxItem.spentCents) {
        maxItem = h;
      }
    }
    const avg = history.length > 0 ? Math.round(tot / history.length) : 0;
    const maxLabel = maxItem?.month ? getShortMonthLabel(maxItem.month) : '';

    // Monthly benchmark for reference line
    let ref = 0;
    const effPeriod = period || data?.period;
    const effLimit = (typeof limitCents === 'number' && limitCents > 0) ? limitCents : (data?.limitCents || 0);

    if (isIncome && avg > 0) {
      ref = avg;
    } else if (typeof benchmarkCents === 'number' && benchmarkCents > 0) {
      ref = benchmarkCents;
    } else if (!isUnbudgeted) {
      if (effPeriod === 'monthly') {
        ref = effLimit || 0;
      } else if (effPeriod === 'annual' && effLimit > 0) {
        ref = Math.round(effLimit / 12);
      }
    }
    return {
      totalSpent: tot,
      avgSpent: avg,
      maxSpentItem: maxItem,
      maxMonthLabel: maxLabel,
      refLimit: ref,
    };
  }, [history, isUnbudgeted, isIncome, period, limitCents, benchmarkCents, data]);

  // Chart layout parameters
  const chart = useMemo(() => {
    if (!history || history.length === 0) return null;

    const W = 400;
    const H = 136;
    const padL = 36;
    const padR = 12;
    const padTop = 16;
    const padBottom = 26;

    const plotW = W - padL - padR;
    const plotH = H - padTop - padBottom;

    const highestVal = Math.max(
      ...history.map((h) => Math.max(0, h.spentCents)),
      refLimit,
      1000
    );
    // Add 18% headroom so bars and reference line don't clip the top
    const yMax = Math.ceil(highestVal * 1.18);

    const slotW = plotW / history.length;
    const barW = Math.min(Math.max(slotW * 0.58, 10), 28);

    // Grid ticks (0 and ~mid or top)
    const midVal = Math.round(yMax / 2);
    const ticks = [
      { y: padTop + plotH, label: '$0' },
      { y: padTop + plotH - (midVal / yMax) * plotH, label: `$${Math.round(midVal / 100)}` },
    ];

    const refY =
      refLimit > 0 ? padTop + plotH - (refLimit / yMax) * plotH : null;

    const bars = history.map((h, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const val = Math.max(0, h.spentCents);
      const hPct = val / yMax;
      const barH = Math.max(hPct * plotH, 2.5);
      const y = padTop + plotH - barH;

      const [yStr, mStr] = (h.month || '2026-01').split('-');
      const d = new Date(Number(yStr) || 2026, (Number(mStr) || 1) - 1, 1);
      const shortMonth = d.toLocaleString('en-US', { month: 'short' });
      // If first month in sequence or January, show 2-digit year suffix
      const showYear = i === 0 || mStr === '01';
      const label = showYear ? `${shortMonth} '${(yStr || '').slice(2)}` : shortMonth;
      const fullLabel = d.toLocaleString('en-US', { month: 'long', year: 'numeric' });

      const isCurrent = h.month === selectedMonth;
      const isOver = refLimit > 0 && h.spentCents > refLimit;

      return {
        ...h,
        x,
        y,
        cx,
        barW,
        barH,
        label,
        fullLabel,
        isCurrent,
        isOver,
      };
    });

    return { W, H, padL, padR, padTop, padBottom, plotW, plotH, ticks, refY, bars };
  }, [history, refLimit, selectedMonth]);

  if (loading && !data) {
    return (
      <div className="py-6 text-center text-xs text-[#8d918b]">
        Loading historical spending…
      </div>
    );
  }

  if (!chart || history.length === 0) {
    return (
      <div className="py-4 text-center text-xs text-[#8d918b]">
        No historical spending data available.
      </div>
    );
  }

  const activeHover = hoverIdx !== null && chart.bars ? chart.bars[hoverIdx] : null;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Chart Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#6f746d]">
            {chartTitle}
          </div>
          <div className="text-xs text-[#18221b] font-medium mt-0.5 truncate">
            {activeHover ? (
              <span className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold">{activeHover.fullLabel}:</span>
                <span className="font-mono-num font-bold text-[#18221b]">
                  {isIncome ? `+${fmtCents(activeHover.spentCents)}` : fmtCents(activeHover.spentCents)}
                </span>
                {!isIncome && refLimit > 0 && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold ${
                      activeHover.spentCents > refLimit ? 'text-[#c43c29]' : 'text-[#185d3b]'
                    }`}
                  >
                    {activeHover.spentCents > refLimit
                      ? `(+${fmtCents(activeHover.spentCents - refLimit)} over)`
                      : `(${fmtCents(refLimit - activeHover.spentCents)} under)`}
                  </span>
                )}
              </span>
            ) : (
              <span>
                {getShortMonthLabel(history[0].month)} – {getShortMonthLabel(history[history.length - 1].month)} ·{' '}
                <span className="text-[#6f746d]">
                  7 months
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Avg / Reference Target indicator */}
        <div className="text-right shrink-0">
          <div className="text-[11px] text-[#8d918b]">Avg / mo</div>
          <div className="font-mono-num text-xs font-bold text-[#18221b]">
            {isIncome ? `+${fmtCents(avgSpent)}` : fmtCents(avgSpent)}
          </div>
        </div>
      </div>

      {/* SVG Bar Chart */}
      <div className="w-full select-none relative">
        <svg
          viewBox={`0 0 ${chart.W} ${chart.H}`}
          className="w-full h-auto overflow-visible block"
          role="img"
          aria-label={isIncome ? 'Historical monthly income chart' : 'Historical monthly spending chart'}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid ticks */}
          {chart.ticks.map((t, i) => (
            <g key={i}>
              <text
                x={chart.padL - 6}
                y={t.y + 3}
                textAnchor="end"
                className="font-mono-num fill-[#8d918b] text-[10px]"
              >
                {t.label}
              </text>
              <line
                x1={chart.padL}
                x2={chart.W - chart.padR}
                y1={t.y}
                y2={t.y}
                stroke="#efeee8"
                strokeWidth="1"
              />
            </g>
          ))}

          {/* Budget Limit / Average Reference Line */}
          {chart.refY !== null && (
            <g>
              <line
                x1={chart.padL}
                x2={chart.W - chart.padR}
                y1={chart.refY}
                y2={chart.refY}
                stroke={isIncome ? '#185d3b' : '#b8862d'}
                strokeWidth="1.25"
                strokeDasharray="3 3"
                opacity="0.85"
              />
              <text
                x={chart.W - chart.padR}
                y={Math.max(chart.refY - 3, 10)}
                textAnchor="end"
                className={`font-mono-num text-[9px] font-semibold ${isIncome ? 'fill-[#185d3b]' : 'fill-[#9c6f21]'}`}
              >
                {isIncome ? 'avg ' : categoryKey ? (period === 'annual' ? 'avg/mo ' : 'limit ') : 'budget '}
                {isIncome ? `+${fmtCents(refLimit)}` : fmtCents(refLimit)}
              </text>
            </g>
          )}

          {/* Monthly Bars */}
          {chart.bars.map((b, i) => {
            const isHovered = hoverIdx === i;
            let fillColor = '#185d3b';
            if (isIncome) {
              fillColor = '#185d3b';
            } else if (isUnbudgeted) {
              fillColor = '#3a5a68';
            } else if (b.isOver) {
              fillColor = '#c43c29';
            }

            return (
              <g
                key={b.month}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => onSelectMonth && onSelectMonth(b.month)}
              >
                {/* Invisible hover expander target */}
                <rect
                  x={b.x - 4}
                  y={chart.padTop}
                  width={b.barW + 8}
                  height={chart.plotH + 20}
                  fill="transparent"
                />

                {/* Background highlight for active or hovered month */}
                {(b.isCurrent || isHovered) && (
                  <rect
                    x={b.x - 3}
                    y={chart.padTop}
                    width={b.barW + 6}
                    height={chart.plotH}
                    rx="5"
                    fill={b.isCurrent ? (b.isOver ? '#c43c29' : '#185d3b') : '#000000'}
                    fillOpacity={b.isCurrent ? 0.08 : 0.04}
                  />
                )}

                {/* The main bar */}
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.barW}
                  height={b.barH}
                  rx="3.5"
                  fill={fillColor}
                  fillOpacity={isHovered ? 1 : b.isCurrent ? 0.95 : 0.72}
                  stroke={b.isCurrent ? '#18221b' : 'none'}
                  strokeWidth={b.isCurrent ? 1.5 : 0}
                  className="transition-all duration-300 ease-out"
                >
                  <title>{`${b.fullLabel}: ${fmtCents(b.spentCents)}${
                    refLimit > 0 ? ` (${fmtCents(refLimit)} limit)` : ''
                  }`}</title>
                </rect>

                {/* X-axis Month Label */}
                <text
                  x={b.cx}
                  y={chart.H - 8}
                  textAnchor="middle"
                  className={`font-mono-num text-[10px] ${
                    b.isCurrent
                      ? b.isOver
                        ? 'fill-[#c43c29] font-bold'
                        : 'fill-[#185d3b] font-bold'
                      : isHovered
                      ? 'fill-[#18221b] font-semibold'
                      : 'fill-[#6f746d]'
                  }`}
                >
                  {b.label}
                </text>

                {/* Active indicator dot under current month */}
                {b.isCurrent && (
                  <circle
                    cx={b.cx}
                    cy={chart.H - 1}
                    r="1.8"
                    fill={b.isOver ? '#c43c29' : '#185d3b'}
                    className="transition-all duration-300 ease-out"
                  />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Quick 3-Metric Summary Footer */}
      <div className="grid grid-cols-3 gap-2 pt-1 border-t border-[#f0efe9] text-center">
        <div className="bg-[#fafaf7] rounded-lg py-1 px-1.5 border border-[#efeee8]">
          <div className="text-[10px] text-[#8d918b]">Average</div>
          <div className="font-mono-num text-[11px] font-bold text-[#18221b] mt-0.5">
            {isIncome ? `+${fmtCents(avgSpent)}` : fmtCents(avgSpent)}
          </div>
        </div>
        <div className="bg-[#fafaf7] rounded-lg py-1 px-1.5 border border-[#efeee8]">
          <div className="text-[10px] text-[#8d918b]">
            Peak {maxMonthLabel ? `(${maxMonthLabel})` : ''}
          </div>
          <div className="font-mono-num text-[11px] font-bold text-[#18221b] mt-0.5 truncate">
            {maxSpentItem ? (isIncome ? `+${fmtCents(maxSpentItem.spentCents)}` : fmtCents(maxSpentItem.spentCents)) : '—'}
          </div>
        </div>
        <div className="bg-[#fafaf7] rounded-lg py-1 px-1.5 border border-[#efeee8]">
          <div className="text-[10px] text-[#8d918b]">Total ({history.length}m)</div>
          <div className="font-mono-num text-[11px] font-bold text-[#18221b] mt-0.5 truncate">
            {isIncome ? `+${fmtCents(totalSpent)}` : fmtCents(totalSpent)}
          </div>
        </div>
      </div>

      <div className="text-[10px] text-center text-[#9ca19a]">
        Click any month bar to jump to that month
      </div>
    </div>
  );
}
