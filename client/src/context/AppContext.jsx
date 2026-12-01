import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { endpoints } from '../lib/api.js';
import { daysAgoISO, monthEndISO, monthStartISO, startOfMonthISO, startOfYearISO, todayISO } from '../lib/format.js';

const AppContext = createContext(null);

function defaultsForMode(mode, custom) {
  const today = todayISO();
  if (mode === 'month') return { start: startOfMonthISO(), end: today };
  if (mode === 'ytd') return { start: startOfYearISO(), end: today };
  if (mode === 'custom') return { start: custom?.start || daysAgoISO(30), end: custom?.end || today };
  return { start: daysAgoISO(90), end: today }; // '90'
}

const defaultFilters = {
  dateMode: '90',
  ...defaultsForMode('90'),
  merchant: '',
  categoryKey: '',
  unbudgeted: false,
  institution: '',
  reimbursable: 'no', // 'no' (exclude reimbursable by default), '', 'yes'
  projectId: '',
  excludeFundMovements: true,
  hideRefunded: true,
};

export function AppProvider({ children }) {
  const [tab, setTab] = useState('analysis');
  const [filters, setFilters] = useState(defaultFilters);
  const [accounts, setAccounts] = useState(null);
  const [categories, setCategories] = useState(null);
  const [projects, setProjects] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [detailTx, setDetailTx] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [newTxIds, setNewTxIds] = useState(() => {
    try {
      const raw = sessionStorage.getItem('budget_app_new_tx_ids');
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });

  const addNewTxIds = useCallback((ids) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    setNewTxIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(Number(id));
      try {
        sessionStorage.setItem('budget_app_new_tx_ids', JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  }, []);

  const clearNewTxId = useCallback((id) => {
    setNewTxIds((prev) => {
      if (!prev.has(Number(id))) return prev;
      const next = new Set(prev);
      next.delete(Number(id));
      try {
        sessionStorage.setItem('budget_app_new_tx_ids', JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  }, []);

  const clearAllNewTxIds = useCallback(() => {
    setNewTxIds(new Set());
    try {
      sessionStorage.removeItem('budget_app_new_tx_ids');
    } catch {}
  }, []);

  const refreshAll = useCallback(() => setRefreshTick((t) => t + 1), []);

  const setFilter = useCallback((patch) => {
    setFilters((f) => {
      const next = { ...f, ...patch };
      if (patch.categoryKey && patch.unbudgeted === undefined) {
        next.unbudgeted = false;
      }
      return next;
    });
  }, []);

  const setDateMode = useCallback((mode, custom) => {
    setFilters((f) => ({ ...f, dateMode: mode, ...defaultsForMode(mode, custom) }));
  }, []);

  const clearFilter = useCallback((key) => {
    if (key === 'date') {
      setFilters((f) => ({ ...f, dateMode: '90', ...defaultsForMode('90') }));
    } else {
      setFilters((f) => ({ ...f, [key]: defaultFilters[key] }));
    }
  }, []);

  const goToTab = useCallback((nextTab, filterPatch) => {
    if (filterPatch) {
      setFilters((f) => ({
        ...f,
        merchant: '',
        categoryKey: '',
        unbudgeted: false,
        institution: '',
        projectId: '',
        ...filterPatch,
      }));
    }
    setTab(nextTab);
    window.scrollTo({ top: 0 });
  }, []);

  const openDetail = useCallback((tx) => setDetailTx(tx), []);
  const closeDetail = useCallback(() => setDetailTx(null), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [a, c, p] = await Promise.all([
          endpoints.accounts(),
          endpoints.categories(),
          endpoints.projects(),
        ]);
        if (!alive) return;
        setAccounts(a);
        setCategories(c);
        setProjects(p);
      } catch (e) {
        if (alive) setLoadError(e.message || 'Failed to load');
      }
    })();
    return () => { alive = false; };
  }, [refreshTick]);

  // Query params for the transaction list, derived from shared filters.
  const txQuery = useMemo(() => {
    const f = filters;
    return {
      start: f.start,
      end: f.end,
      categoryKey: f.categoryKey || undefined,
      unbudgeted: f.unbudgeted ? 'true' : undefined,
      institution: f.institution || undefined,
      reimbursable: f.reimbursable === 'yes' ? 'true' : f.reimbursable === 'no' ? 'false' : undefined,
      projectId: f.projectId || undefined,
      excludeFundMovements: f.excludeFundMovements ? 'true' : 'false',
      hideRefunded: f.hideRefunded ? 'true' : 'false',
    };
  }, [filters]);

  const categoryLabel = useCallback(
    (key) => {
      if (!key) return 'Uncategorized';
      const c = (categories || []).find((x) => x.key === key);
      return c ? `${c.emoji ? c.emoji + ' ' : ''}${c.label}` : key;
    },
    [categories]
  );

  const value = {
    tab, setTab: goToTab,
    filters, setFilter, setDateMode, clearFilter, defaultsForMode,
    accounts, categories, projects, loadError,
    detailTx, openDetail, closeDetail,
    txQuery, categoryLabel,
    refreshAll,
    refreshTick,
    newTxIds,
    addNewTxIds,
    clearNewTxId,
    clearAllNewTxIds,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  return useContext(AppContext);
}

// Handy date helpers for other components
export { monthStartISO, monthEndISO };
