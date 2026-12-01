/**
 * Builds a small synthetic export in the import script's expected layout.
 * Used by scripts/make-fixture.js and by tests.
 *
 * Contents (~22 transactions across 2 accounts):
 *  - 2 accounts (Sample Credit Card, Sample Checking)
 *  - 2 budgets: groceries (monthly, with prior-month history for rollover),
 *    dining (annual)
 *  - 1 refund pair (refund linked to original)
 *  - 1 merchant rule
 *  - 1 project (Summer Trip)
 *  - 1 custom category
 */
export function buildFixture() {
  const accounts = [
    { id: 'acct-credit', name: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', kind: 'credit', isManual: false, balanceCents: 124500, limitCents: 1000000, lastSyncAt: '2026-10-15T12:00:00Z', archived: false },
    { id: 'acct-cash', name: 'Sample Checking', institution: 'Sample Credit Union', lastFour: '5678', kind: 'cash', isManual: false, balanceCents: 450000, archived: false },
  ];

  const categories = [
    { key: 'books', label: 'Books', emoji: '📚' },
  ];

  const projects = [
    { id: 'proj-trip', name: 'Summer Trip 2026', date: '2026-10-02', archived: false },
  ];

  const txs = [];
  const add = (t) => txs.push({ id: `tx-${txs.length + 1}`, kind: 'expense', reimbursable: false, pending: false, ...t });

  // Prior-month grocery history (Sep 2026) — for rollover spot-check.
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-03', merchant: 'Fresh Market', amountCents: 8420, categoryKey: 'groceries' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-11', merchant: 'Green Grocer', amountCents: 6235, categoryKey: 'groceries' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-20', merchant: 'Fresh Market', amountCents: 5100, categoryKey: 'groceries' });

  // October groceries.
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-02', merchant: 'Fresh Market', amountCents: 9130, categoryKey: 'groceries' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-09', merchant: 'Green Grocer', amountCents: 4825, categoryKey: 'groceries' });

  // Dining.
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-15', merchant: 'Corner Bistro', amountCents: 7800, categoryKey: 'dining' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-05', merchant: 'Corner Bistro', amountCents: 6540, categoryKey: 'dining', projectId: 'proj-trip', projectName: 'Summer Trip 2026' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-12', merchant: 'Coffee Roasters', amountCents: 1290, categoryKey: 'dining' });

  // Refund pair: original purchase + refund a few days later.
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-06', merchant: 'Online Store', amountCents: 4599, kind: 'expense', categoryKey: 'shopping', externalId: 'fixture-orig-store' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-10', merchant: 'Online Store Refund', amountCents: 4599, kind: 'income', categoryKey: 'shopping', externalId: 'fixture-refund-store' });

  // Checking account: rent + payroll + interest.
  add({ accountId: 'acct-cash', accountName: 'Sample Checking', institution: 'Sample Credit Union', lastFour: '5678', date: '2026-09-29', merchant: '12345ACME RENT - Pre-authorized debit', amountCents: 220000, categoryKey: 'housing' });
  add({ accountId: 'acct-cash', accountName: 'Sample Checking', institution: 'Sample Credit Union', lastFour: '5678', date: '2026-10-01', merchant: 'Payroll Deposit', amountCents: 350000, kind: 'income', categoryKey: 'income' });
  add({ accountId: 'acct-cash', accountName: 'Sample Checking', institution: 'Sample Credit Union', lastFour: '5678', date: '2026-10-15', merchant: 'Interest', amountCents: 412, kind: 'income', categoryKey: 'income' });

  // Utilities / transport / misc.
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-08', merchant: 'City Gas', amountCents: 6844, categoryKey: 'utilities' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-08', merchant: 'Metro Electric', amountCents: 9210, categoryKey: 'utilities' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-03', merchant: 'City Transit', amountCents: 1845, categoryKey: 'transport' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-14', merchant: 'Highway Fuel', amountCents: 6200, categoryKey: 'transport' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-07', merchant: 'Pet Care Clinic', amountCents: 8995, categoryKey: 'pets' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-11', merchant: 'Bookshop', amountCents: 3420, categoryKey: 'books', notes: 'fixture custom category' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-09-25', merchant: 'Streaming Service', amountCents: 1699, categoryKey: 'entertainment' });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-13', merchant: 'Neighborhood Pharmacy', amountCents: 2310, categoryKey: 'health', reimbursable: true });
  add({ accountId: 'acct-credit', accountName: 'Sample Rewards Card', institution: 'Sample Bank', lastFour: '1234', date: '2026-10-16', merchant: '7-Eleven', amountCents: 615, categoryKey: 'dining', pending: true });

  const budgets = [
    { categoryKey: 'groceries', period: 'monthly', limitCents: 60000 },
    { categoryKey: 'dining', period: 'annual', limitCents: 360000 },
  ];

  const merchant_rules = [
    { merchantKey: 'FRESH MARKET', categoryKey: 'groceries' },
  ];

  const refund_links = [
    { refundTxId: 'fixture-refund-store', originalTxId: 'fixture-orig-store' },
  ];

  return {
    'accounts.json': accounts,
    'categories.json': categories,
    'projects.json': projects,
    'transactions.json': txs,
    'budgets.json': budgets,
    'merchant_rules.json': merchant_rules,
    'refund_links.json': refund_links,
  };
}
