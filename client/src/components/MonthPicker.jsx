import React, { useState } from 'react';
import { useApp } from '../context/AppContext.jsx';
import { addMonths, currentMonthKey, dateLabel, monthLabel } from '../lib/format.js';

// Year-grouped month picker dropdown: "‹ March 2026 ›" with dropdown.
export default function MonthPicker({ value, onChange, maxMonth }) {
  const [open, setOpen] = useState(false);
  const years = [];
  const curYear = new Date().getFullYear();
  for (let y = curYear + 1; y >= curYear - 5; y--) years.push(y);

  const isFuture = (mk) => maxMonth && mk > maxMonth;

  return (
    <div className="monthpicker">
      <button className="icon-btn" onClick={() => onChange(addMonths(value, -1))} aria-label="Previous month">‹</button>
      <button className="monthpicker-label" onClick={() => setOpen((o) => !o)}>
        {monthLabel(value)} <span className="caret">▾</span>
      </button>
      <button
        className="icon-btn"
        onClick={() => onChange(addMonths(value, 1))}
        aria-label="Next month"
        disabled={maxMonth && value >= maxMonth}
      >
        ›
      </button>
      {open && (
        <>
          <div className="dropdown-backdrop" onClick={() => setOpen(false)} />
          <div className="monthpicker-dropdown">
            {years.map((y) => (
              <div key={y} className="mp-year">
                <div className="mp-year-label">{y}</div>
                <div className="mp-months">
                  {Array.from({ length: 12 }, (_, i) => {
                    const mk = `${y}-${String(i + 1).padStart(2, '0')}`;
                    const disabled = isFuture(mk);
                    return (
                      <button
                        key={mk}
                        className={`mp-month ${mk === value ? 'active' : ''}`}
                        disabled={disabled}
                        onClick={() => { onChange(mk); setOpen(false); }}
                      >
                        {new Date(y, i, 1).toLocaleString('en-US', { month: 'short' })}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
