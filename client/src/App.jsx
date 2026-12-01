import React from 'react';
import { AppProvider, useApp } from './context/AppContext.jsx';
import Transactions from './pages/Transactions.jsx';
import Budgets from './pages/Budgets.jsx';
import Analysis from './pages/Analysis.jsx';
import Accounts from './pages/Accounts.jsx';
import Projects from './pages/Projects.jsx';
import Settings from './pages/Settings.jsx';
import TransactionDetail from './components/TransactionDetail.jsx';
import {
  HomeIcon,
  TransactionsIcon,
  FolderIcon,
  ChartBarIcon,
  CreditCardIcon,
} from './components/Icons.jsx';

const TABS = [
  { id: 'analysis', label: 'Overview', Icon: HomeIcon },
  { id: 'transactions', label: 'Transactions', Icon: TransactionsIcon },
  { id: 'projects', label: 'Projects', Icon: FolderIcon },
  { id: 'budgets', label: 'Budgets', Icon: ChartBarIcon },
  { id: 'accounts', label: 'Accounts', Icon: CreditCardIcon },
];

function Shell() {
  const { tab, setTab, loadError, detailTx } = useApp();
  const activeNavId = tab === 'settings' ? 'budgets' : tab;

  return (
    <div className="app">
      <main className="main">
        {loadError && <div className="state-note error mb-4">Couldn't load app data: {loadError}</div>}
        {tab === 'transactions' && <Transactions />}
        {tab === 'budgets' && <Budgets />}
        {tab === 'analysis' && <Analysis />}
        {tab === 'accounts' && <Accounts />}
        {tab === 'projects' && <Projects />}
        {tab === 'settings' && <Settings />}
      </main>

      <div className="dock-wrap">
        <nav className="dock" aria-label="Primary navigation">
          {TABS.map(({ id, label, Icon }) => {
            const isActive = activeNavId === id;
            return (
              <button
                key={id}
                className={`dock-btn ${isActive ? 'active' : ''}`}
                onClick={() => setTab(id)}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon className={`w-[18px] h-[18px] transition-transform ${isActive ? 'scale-105' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {detailTx && <TransactionDetail />}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
