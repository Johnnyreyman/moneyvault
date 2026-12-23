/* ============================================================
   model.js — data schema, seed data, and selectors
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  MV.APP_VERSION = '1.0.0';

  const M = MV.model = {};

  M.ACCOUNT_TYPES = [
    { id: 'checking', label: 'Checking', group: 'asset', sign: 1 },
    { id: 'savings', label: 'Savings', group: 'asset', sign: 1 },
    { id: 'cash', label: 'Cash', group: 'asset', sign: 1 },
    { id: 'credit', label: 'Credit Card', group: 'liability', sign: -1 },
    { id: 'loan', label: 'Loan', group: 'liability', sign: -1 },
    { id: 'investment', label: 'Investment', group: 'asset', sign: 1 },
    { id: 'asset', label: 'Other Asset', group: 'asset', sign: 1 },
    { id: 'liability', label: 'Other Liability', group: 'liability', sign: -1 }
  ];
  M.accountType = (id) => M.ACCOUNT_TYPES.find(t => t.id === id) || M.ACCOUNT_TYPES[0];

  M.FREQUENCIES = [
    { id: 'weekly', label: 'Weekly' },
    { id: 'biweekly', label: 'Every 2 weeks' },
    { id: 'semimonthly', label: 'Twice a month (1st & 15th)' },
    { id: 'monthly', label: 'Monthly' },
    { id: 'quarterly', label: 'Quarterly' },
    { id: 'annual', label: 'Annually' },
    { id: 'custom', label: 'Custom (enter dates)' }
  ];

  M.CLEARED = ['uncleared', 'cleared', 'reconciled'];

  M.DEBT_TYPES = [
    { id: 'credit', label: 'Credit Card' },
    { id: 'auto', label: 'Auto Loan' },
    { id: 'student', label: 'Student Loan' },
    { id: 'medical', label: 'Medical' },
    { id: 'personal', label: 'Personal Loan' },
    { id: 'mortgage', label: 'Mortgage' },
    { id: 'other', label: 'Other' }
  ];
  M.debtType = (id) => M.DEBT_TYPES.find(t => t.id === id) || M.DEBT_TYPES[M.DEBT_TYPES.length - 1];

  M.DEBT_METHODS = [
    { id: 'snowball', label: 'Snowball (smallest balance first)' },
    { id: 'avalanche', label: 'Avalanche (highest interest first)' }
  ];

  /* ---------- seed categories ---------- */
  M.SEED_CATEGORIES = {
    expense: [
      ['Housing', ['Rent/Mortgage', 'Utilities', 'Home Maintenance', 'Property Tax', 'Renters/Home Insurance']],
      ['Transportation', ['Fuel', 'Auto Payment', 'Auto Insurance', 'Public Transit', 'Parking', 'Repairs']],
      ['Food', ['Groceries', 'Dining Out', 'Coffee']],
      ['Health', ['Health Insurance', 'Doctor', 'Pharmacy', 'Gym']],
      ['Debt', ['Credit Card Payment', 'Student Loan', 'Personal Loan']],
      ['Personal', ['Clothing', 'Personal Care', 'Subscriptions', 'Entertainment', 'Hobbies']],
      ['Family', ['Childcare', 'Kids Activities', 'Pets']],
      ['Giving', ['Charity', 'Gifts']],
      ['Financial', ['Savings Transfer', 'Investments', 'Fees', 'Taxes']],
      ['Miscellaneous', ['Other', 'Uncategorized']]
    ],
    income: [
      ['Income', ['Salary', 'Hourly Wages', 'Bonus', 'Commission', 'Overtime']],
      ['Other Income', ['Freelance', 'Business', 'Dividends', 'Interest', 'Rental Income', 'Refunds', 'Gifts Received', 'Side Hustle']]
    ]
  };

  /* ---------- default database ---------- */
  M.defaultData = function (name) {
    const now = new Date().toISOString();
    const data = {
      meta: {
        name: name || 'My Finances',
        createdAt: now,
        updatedAt: now,
        appVersion: MV.APP_VERSION,
        schema: 1,
        wizardComplete: false
      },
      settings: {
        currency: 'USD',
        dateFormat: 'auto',
        theme: 'light',
        budgetMode: 'monthly',
        decimalPlaces: 2
      },
      accounts: [],
      categories: [],
      payees: [],
      transactions: [],
      schedules: [],   // income sources / recurring cash-flow
      budgets: [],     // { id, name, kind:'monthly'|'paycheck', allocations:{catId:amt}, scheduleId? }
      paycheckPlans: [], // { id, scheduleId, allocations:{catId:amt} }
      reconciliations: [],
      receipts: [],
      bills: [],
      debts: [],      // { id, name, type, balance, originalBalance, interestRate, minimumPayment, dueDay, accountId?, categoryId?, notes, payments:[{id,date,amount,note,txId?}] }
      goals: []       // { id, name, type, target, starting, monthly, targetDate, accountId?, categoryId?, notes, contributions:[{id,date,amount,note,txId?}] }
    };
    M.seedCategories(data);
    return data;
  };

  M.seedCategories = function (data) {
    Object.keys(M.SEED_CATEGORIES).forEach(type => {
      M.SEED_CATEGORIES[type].forEach(([parentName, children]) => {
        const parent = {
          id: MV.util.uid('cat'), name: parentName, type: type, parentId: null,
          color: MV.util.colorFromString(parentName), budgetable: type === 'expense', system: true
        };
        data.categories.push(parent);
        children.forEach(cn => {
          data.categories.push({
            id: MV.util.uid('cat'), name: cn, type: type, parentId: parent.id,
            color: MV.util.colorFromString(parentName + cn), budgetable: type === 'expense', system: true
          });
        });
      });
    });
  };

  /* ---------- selectors ---------- */
  M.account = (data, id) => data.accounts.find(a => a.id === id) || null;
  M.category = (data, id) => data.categories.find(c => c.id === id) || null;
  M.payee = (data, id) => data.payees.find(p => p.id === id) || null;

  M.categoryName = function (data, id) {
    if (!id) return '—';
    const c = M.category(data, id);
    return c ? c.name : '—';
  };
  M.categoryFullName = function (data, id) {
    const c = M.category(data, id); if (!c) return '—';
    if (c.parentId) { const p = M.category(data, c.parentId); if (p) return p.name + ': ' + c.name; }
    return c.name;
  };
  M.categoriesByType = (data, type) => data.categories.filter(c => c.type === type);
  M.topExpenseCategories = (data) => data.categories.filter(c => c.type === 'expense' && !c.parentId);
  M.topIncomeCategories = (data) => data.categories.filter(c => c.type === 'income' && !c.parentId);

  // Flat list of pickable categories: [{ id, label, type }] (children prefixed with parent name)
  M.categoryOptions = function (data, typeFilter) {
    const out = [];
    const types = typeFilter ? [typeFilter] : ['expense', 'income'];
    types.forEach(type => {
      data.categories.filter(c => c.type === type && !c.parentId).forEach(top => {
        const children = data.categories.filter(c => c.parentId === top.id);
        if (children.length) children.forEach(c => out.push({ id: c.id, label: top.name + ': ' + c.name, type: type }));
        else out.push({ id: top.id, label: top.name, type: type });
      });
    });
    return out;
  };

  // Effective category for a transaction (split => 'Split')
  M.txCategoryLabel = function (data, tx) {
    if (tx.splits && tx.splits.length) return 'Split (' + tx.splits.length + ')';
    let label = (tx.transferAccountId && !tx.categoryId) ? 'Transfer' : M.categoryFullName(data, tx.categoryId);
    if (tx.goalId) {
      const goal = M.goal(data, tx.goalId);
      if (goal && goal.name) label = (label && label !== '—') ? label + ' · ' + goal.name : goal.name;
    }
    return label;
  };

  // Flat list of pickable accounts: [{ id, label }]
  M.accountOptions = function (data) {
    return (data.accounts || []).map(a => ({ id: a.id, label: a.name + (a.closed ? ' (closed)' : ''), type: a.type }));
  };

  /* ---------- splits ---------- */
  // A split is { accountId, categoryId, amount, memo }. Amounts carry the sign of the parent
  // transaction. accountId is optional and falls back to the transaction's own account.
  M.txSplitRows = (tx) => (tx && Array.isArray(tx.splits)) ? tx.splits : [];
  M.txSplitTotal = (tx) => MV.util.round2(M.txSplitRows(tx).reduce((s, r) => s + MV.util.num(r.amount), 0));
  M.txSplitAbsTotal = (tx) => MV.util.round2(M.txSplitRows(tx).reduce((s, r) => s + Math.abs(MV.util.num(r.amount)), 0));
  M.txSplitCategoryNames = (data, tx) => M.txSplitRows(tx).map(r => M.categoryFullName(data, r.categoryId));
  M.txSplitMemos = (tx) => M.txSplitRows(tx).map(r => (r.memo || '').trim()).filter(Boolean);

  // Human readable category list of a transaction (splits joined together)
  M.txCategorySummary = function (data, tx, accountId) {
    const rows = M.txSplitRows(tx);
    if (rows.length) {
      const names = rows
        .filter(r => !accountId || (r.accountId || tx.accountId) === accountId)
        .map(r => M.categoryFullName(data, r.categoryId))
        .filter(n => n && n !== '—');
      return names.length ? names.join(' / ') : 'Split';
    }
    return M.txCategoryLabel(data, tx);
  };

  /* ---------- account portions ---------- */
  // Which accounts a transaction touches and how much of it belongs to each one.
  M.txPortionAccountIds = function (data, tx) {
    if (!tx) return [];
    const rows = M.txSplitRows(tx);
    if (!rows.length) return tx.accountId ? [tx.accountId] : [];
    const ids = [];
    rows.forEach(r => {
      const id = r.accountId || tx.accountId;
      if (id && ids.indexOf(id) < 0) ids.push(id);
    });
    return ids;
  };

  // Amount of a transaction that belongs to one account.
  M.txPortionAmount = function (data, tx, accountId) {
    if (!tx) return 0;
    const rows = M.txSplitRows(tx);
    if (!rows.length) return tx.accountId === accountId ? MV.util.num(tx.amount) : 0;
    let sum = 0;
    rows.forEach(r => { if ((r.accountId || tx.accountId) === accountId) sum += MV.util.num(r.amount); });
    return MV.util.round2(sum);
  };

  // Account names involved in a transaction (joined for display).
  M.txAccountNames = function (data, tx) {
    const names = M.txPortionAccountIds(data, tx)
      .map(id => { const a = M.account(data, id); return a ? a.name : ''; })
      .filter(Boolean);
    return names.length ? names.join(' / ') : '—';
  };

  // Clean up txs that were incorrectly saved as transfers due to prior dialog bug.
  // If a tx has transferAccountId but is not part of a linked transfer pair, clear it
  // so it can display its category (or be edited to assign one).
  M.sanitizeData = function (data) {
    if (!data || typeof data !== 'object') return data;
    ['accounts', 'categories', 'payees', 'transactions', 'schedules', 'budgets', 'paycheckPlans', 'reconciliations', 'receipts', 'bills', 'debts', 'goals'].forEach(k => {
      if (!Array.isArray(data[k])) data[k] = [];
    });
    const txs = data.transactions;
    const hasLink = new Set();
    txs.forEach(t => {
      if (t.transferId) hasLink.add(t.transferId);
      if (t.id) {
        if (txs.some(x => x.transferId === t.id)) hasLink.add(t.id);
      }
    });
    txs.forEach(t => {
      if (t.transferAccountId && !t.transferId && !hasLink.has(t.id)) {
        t.transferAccountId = null;
      }
    });
    M.ensureDebtCategories(data);
    M.ensureGoalCategories(data);
    const goalIds = new Set((data.goals || []).map(g => g.id));
    const billIds = new Set((data.bills || []).map(b => b.id));
    (data.bills || []).forEach(b => {
      if (!Array.isArray(b.addedDates)) b.addedDates = [];
    });
    (data.transactions || []).forEach(t => {
      if (t.goalId && !goalIds.has(t.goalId)) t.goalId = null;
      if (t.billId && !billIds.has(t.billId)) {
        t.billId = null;
        t.billDate = null;
      }
    });
    return data;
  };

  // Signed amount in the account's own ledger perspective
  M.accountBalance = function (data, accountId, uptoISO) {
    const acct = M.account(data, accountId);
    if (!acct) return 0;
    let bal = MV.util.num(acct.openingBalance);
    data.transactions.forEach(tx => {
      if (uptoISO && tx.date > uptoISO) return;
      bal += M.txPortionAmount(data, tx, accountId);
    });
    return MV.util.round2(bal);
  };

  M.accountClearedBalance = function (data, accountId) {
    const acct = M.account(data, accountId);
    if (!acct) return 0;
    let bal = 0;
    data.transactions.forEach(tx => {
      if (tx.cleared !== 'cleared' && tx.cleared !== 'reconciled') return;
      bal += M.txPortionAmount(data, tx, accountId);
    });
    return MV.util.round2(bal);
  };

  M.transactionsForAccount = function (data, accountId) {
    return data.transactions
      .filter(t => M.txPortionAccountIds(data, t).indexOf(accountId) >= 0)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || '').localeCompare(b.createdAt || '')));
  };

  M.allTransactionsSorted = function (data) {
    return data.transactions.slice().sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : (b.createdAt || '').localeCompare(a.createdAt || '')));
  };

  // Sum by category within [fromISO,toISO] for a given type
  M.categorySpend = function (data, categoryId, fromISO, toISO) {
    // include children of a parent category
    const cat = M.category(data, categoryId);
    const ids = new Set([categoryId]);
    if (cat && !cat.parentId) data.categories.forEach(c => { if (c.parentId === categoryId) ids.add(c.id); });
    let sum = 0;
    data.transactions.forEach(tx => {
      if (fromISO && tx.date < fromISO) return;
      if (toISO && tx.date > toISO) return;
      const parts = M.txSplitRows(tx).length
        ? M.txSplitRows(tx).map(r => ({ categoryId: r.categoryId, amount: MV.util.num(r.amount) }))
        : (tx.categoryId ? [{ categoryId: tx.categoryId, amount: MV.util.num(tx.amount) }] : []);
      parts.forEach(p => {
        if (!p.categoryId || !ids.has(p.categoryId)) return;
        // expense categories store negative amounts; report positive spend
        const c = M.category(data, p.categoryId);
        if (c && c.type === 'expense') sum += Math.abs(Math.min(0, p.amount));
        else sum += p.amount;
      });
    });
    return MV.util.round2(sum);
  };

  M.monthRange = function (monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    const from = y + '-' + String(m).padStart(2, '0') + '-01';
    const last = new Date(y, m, 0).getDate();
    const to = y + '-' + String(m).padStart(2, '0') + '-' + String(last).padStart(2, '0');
    return { from: from, to: to, year: y, month: m, days: last };
  };

  M.monthTotals = function (data, monthKey) {
    const { from, to } = M.monthRange(monthKey);
    let income = 0, expense = 0;
    data.transactions.forEach(tx => {
      if (tx.date < from || tx.date > to) return;
      if (tx.transferAccountId) return; // transfers net out
      const amt = MV.util.num(tx.amount);
      if (amt >= 0) income += amt; else expense += -amt;
    });
    return { income: MV.util.round2(income), expense: MV.util.round2(expense), net: MV.util.round2(income - expense) };
  };

  M.netWorth = function (data) {
    let assets = 0, liabilities = 0;
    data.accounts.forEach(a => {
      if (a.closed) return;
      const bal = M.accountBalance(data, a.id);
      const t = M.accountType(a.type);
      if (t.group === 'liability') liabilities += Math.abs(bal);
      else assets += bal;
    });
    return { assets: MV.util.round2(assets), liabilities: MV.util.round2(liabilities), net: MV.util.round2(assets - liabilities) };
  };

  /* ---------- debt tracking (snowball / avalanche) ---------- */
  M.debt = (data, id) => (data.debts || []).find(x => x.id === id) || null;

  // Auto-managed expense category that mirrors each debt. Transactions can be
  // assigned to it from the ledger like any other category, which links them to
  // the debt without changing the transaction schema.
  M.debtCategory = function (data, debt) {
    if (!debt) return null;
    if (debt.categoryId) {
      const byId = (data.categories || []).find(c => c.id === debt.categoryId);
      if (byId) return byId;
    }
    return (data.categories || []).find(c => c.debtId === debt.id) || null;
  };

  M.debtCategoryParent = function (data) {
    if (!Array.isArray(data.categories)) data.categories = [];
    let parent = data.categories.find(c => c.type === 'expense' && !c.parentId && c.name === 'Loans');
    if (!parent) parent = data.categories.find(c => c.type === 'expense' && !c.parentId && c.name === 'Debt');
    if (!parent) {
      parent = {
        id: MV.util.uid('cat'), name: 'Loans', type: 'expense', parentId: null,
        color: MV.util.colorFromString('Loans'), budgetable: true, system: false
      };
      data.categories.push(parent);
    }
    return parent;
  };

  M.ensureDebtCategory = function (data, debt) {
    if (!debt || !debt.id) return null;
    const parent = M.debtCategoryParent(data);
    let cat = M.debtCategory(data, debt);
    if (!cat) {
      cat = {
        id: MV.util.uid('cat'), name: debt.name || 'Debt', type: 'expense',
        parentId: parent.id, color: MV.util.colorFromString('debt' + debt.id),
        budgetable: true, system: false, temporary: true, debtId: debt.id
      };
      data.categories.push(cat);
    } else {
      cat.type = 'expense';
      cat.parentId = cat.parentId || parent.id;
      cat.debtId = debt.id;
      cat.temporary = true;
      cat.budgetable = true;
      if (debt.name) cat.name = debt.name;
    }
    debt.categoryId = cat.id;
    return cat;
  };

  // Create/update the category for every debt and prune orphaned temporary ones.
  M.ensureDebtCategories = function (data) {
    if (!data || !Array.isArray(data.debts)) return data;
    if (!Array.isArray(data.categories)) data.categories = [];
    data.debts.forEach(debt => M.ensureDebtCategory(data, debt));
    data.categories = data.categories.filter(c => !(c.temporary && c.debtId && !data.debts.some(debt => debt.id === c.debtId)));
    return data;
  };

  // Amount of a transaction that is assigned to a debt's category.
  M.debtTransactionAmount = function (data, debt, tx) {
    const cat = M.debtCategory(data, debt);
    if (!cat || !tx) return 0;
    const rows = Array.isArray(tx.splits) ? tx.splits : [];
    if (!rows.length) return tx.categoryId === cat.id ? MV.util.num(tx.amount) : 0;
    return MV.util.round2(rows.reduce((s, r) => s + (r.categoryId === cat.id ? MV.util.num(r.amount) : 0), 0));
  };

  // Ledger transactions assigned to a debt's category (directly or via a split).
  M.debtTransactions = function (data, debt) {
    const cat = M.debtCategory(data, debt);
    if (!cat) return [];
    return data.transactions.filter(tx => {
      if (tx.categoryId === cat.id) return true;
      return (tx.splits || []).some(r => r.categoryId === cat.id);
    }).sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
  };

  // Total of the payments explicitly logged against this debt.
  M.debtPaid = function (debt) {
    const paid = (debt.payments || []).reduce((s, p) => s + Math.abs(MV.util.num(p.amount)), 0);
    return MV.util.round2(paid);
  };

  // How far the debt has been paid down overall (original minus current balance).
  // This drives the progress bar, so it stays consistent even when a debt was added
  // with a starting balance that already reflects past payments.
  M.debtPaidDown = function (debt) {
    const start = MV.util.num(debt.originalBalance);
    if (start > 0) return MV.util.round2(MV.util.clamp(start - M.debtBalance(debt), 0, start));
    return M.debtPaid(debt);
  };

  // Fraction of the original balance that has been paid off (0..1).
  M.debtProgress = function (debt) {
    const start = MV.util.num(debt.originalBalance) || (MV.util.num(debt.balance) + M.debtPaid(debt));
    if (start <= 0) return M.debtBalance(debt) <= 0 ? 1 : 0;
    const paid = Math.max(0, start - M.debtBalance(debt));
    return MV.util.clamp(paid / start, 0, 1);
  };

  // Current balance owed: the stored balance wins; otherwise derive from original minus payments.
  M.debtBalance = function (debt) {
    if (debt.balance != null && debt.balance !== '') return MV.util.round2(Math.max(0, MV.util.num(debt.balance)));
    const start = MV.util.num(debt.originalBalance);
    return MV.util.round2(Math.max(0, start - M.debtPaid(debt)));
  };

  M.debtIsPaidOff = (debt) => M.debtBalance(debt) <= 0.005;

  M.debtTotals = function (data) {
    const debts = data.debts || [];
    let balance = 0, original = 0, paid = 0, paidOff = 0;
    debts.forEach(d => {
      balance += M.debtBalance(d);
      original += MV.util.num(d.originalBalance) || (M.debtBalance(d) + M.debtPaid(d));
      paid += M.debtPaidDown(d);
      if (M.debtIsPaidOff(d)) paidOff++;
    });
    return {
      count: debts.length,
      active: debts.length - paidOff,
      paidOff: paidOff,
      balance: MV.util.round2(balance),
      original: MV.util.round2(original),
      paid: MV.util.round2(paid),
      progress: original > 0 ? MV.util.clamp((original - balance) / original, 0, 1) : 0
    };
  };

  // Order debts for payoff. Snowball = smallest current balance first; avalanche = highest APR first.
  // Paid-off debts always sink to the bottom.
  M.snowballOrder = function (data, method) {
    method = method || 'snowball';
    const debts = (data.debts || []).slice();
    debts.sort((a, b) => {
      const ap = M.debtIsPaidOff(a) ? 1 : 0, bp = M.debtIsPaidOff(b) ? 1 : 0;
      if (ap !== bp) return ap - bp;
      if (method === 'avalanche') {
        const r = MV.util.num(b.interestRate) - MV.util.num(a.interestRate);
        if (r) return r;
      }
      const bal = M.debtBalance(a) - M.debtBalance(b);
      if (bal) return bal;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return debts;
  };

  // The debt the user should attack next (smallest active balance / highest rate).
  M.debtFocus = function (data, method) {
    const order = M.snowballOrder(data, method);
    return order.find(d => !M.debtIsPaidOff(d)) || null;
  };

  // Simulate the payoff schedule month by month. A fixed monthly budget (every
  // minimum payment plus `extra`) is thrown at the focus debt each month, so the
  // freed-up minimums snowball into the next debt. Pure + deterministic for testing.
  M.debtPayoffPlan = function (data, extra, method) {
    method = method || 'snowball';
    const active = (data.debts || []).filter(d => !M.debtIsPaidOff(d)).map(d => ({
      id: d.id, name: d.name || 'Debt',
      balance: M.debtBalance(d),
      rate: MV.util.num(d.interestRate) / 100 / 12,
      min: Math.max(0, MV.util.num(d.minimumPayment))
    }));
    if (!active.length) return { months: 0, totalInterest: 0, order: [], debtFreeDate: null, monthlyBudget: 0 };

    active.sort((a, b) => method === 'avalanche'
      ? (b.rate - a.rate || a.balance - b.balance)
      : (a.balance - b.balance || b.rate - a.rate));

    const monthlyBudget = MV.util.round2(active.reduce((s, d) => s + d.min, 0) + Math.max(0, MV.util.num(extra)));
    if (monthlyBudget <= 0) return { months: Infinity, totalInterest: null, order: [], debtFreeDate: null, monthlyBudget: 0, stalled: true };

    let month = 0, totalInterest = 0;
    const order = [];
    while (active.some(d => d.balance > 0.005) && month < 1200) {
      month++;
      active.forEach(d => { if (d.balance > 0.005) { const i = d.balance * d.rate; d.balance += i; totalInterest += i; } });
      let pool = monthlyBudget;
      for (let i = 0; i < active.length && pool > 0.005; i++) {
        const d = active[i];
        if (d.balance <= 0.005) continue;
        const pay = Math.min(pool, d.balance);
        d.balance = MV.util.round2(d.balance - pay);
        pool = MV.util.round2(pool - pay);
        if (d.balance <= 0.005 && !d._paidMonth) { d._paidMonth = month; order.push({ id: d.id, name: d.name, month: month, interest: MV.util.round2(totalInterest) }); }
      }
    }
    let debtFreeDate = null;
    if (isFinite(month) && month < 1200) {
      const dt = new Date();
      debtFreeDate = MV.util.toISO(new Date(dt.getFullYear(), dt.getMonth() + month, dt.getDate()));
    }
    return { months: month, totalInterest: MV.util.round2(totalInterest), order: order, debtFreeDate: debtFreeDate, monthlyBudget: monthlyBudget };
  };

  // Friendly, encouraging copy that reacts to how far along a debt is.
  M.debtEncouragement = function (debt) {
    const pct = M.debtProgress(debt) * 100;
    const payments = (debt.payments || []).length;
    if (M.debtIsPaidOff(debt)) return '🎉 Paid off! That is a weight lifted — celebrate this win!';
    if (!payments) return '🌱 Fresh start! Log your first payment and the momentum begins.';
    if (pct >= 90) return '🔥 So close — the finish line is in sight. One more push!';
    if (pct >= 75) return '🚀 75% there! You can practically see the payoff.';
    if (pct >= 50) return '💪 Over halfway — this is where champions are made!';
    if (pct >= 25) return '🌟 Great progress. Every payment is building real momentum.';
    return '👏 Nice first steps — small consistent payments win the race.';
  };

  /* ---------- savings goals ---------- */
  M.GOAL_TYPES = [
    { id: 'emergency', label: 'Emergency fund' },
    { id: 'vacation', label: 'Vacation' },
    { id: 'purchase', label: 'Purchase' },
    { id: 'home', label: 'Home' },
    { id: 'education', label: 'Education' },
    { id: 'other', label: 'Other' }
  ];
  M.goalType = (id) => M.GOAL_TYPES.find(t => t.id === id) || M.GOAL_TYPES[M.GOAL_TYPES.length - 1];
  M.goal = (data, id) => (data.goals || []).find(x => x.id === id) || null;
  M.isSavingsAccount = function (data, id) {
    const a = M.account(data, id);
    return !!(a && a.type === 'savings');
  };

  // Auto-managed expense category that mirrors each goal, same idea as debts.
  M.goalCategory = function (data, goal) {
    if (!goal) return null;
    if (goal.categoryId) {
      const byId = (data.categories || []).find(c => c.id === goal.categoryId);
      if (byId) return byId;
    }
    return (data.categories || []).find(c => c.goalId === goal.id) || null;
  };

  M.goalCategoryParent = function (data) {
    if (!Array.isArray(data.categories)) data.categories = [];
    let parent = data.categories.find(c => c.type === 'expense' && !c.parentId && c.name === 'Goals');
    if (!parent) {
      parent = {
        id: MV.util.uid('cat'), name: 'Goals', type: 'expense', parentId: null,
        color: MV.util.colorFromString('Goals'), budgetable: true, system: false
      };
      data.categories.push(parent);
    }
    return parent;
  };

  M.ensureGoalCategory = function (data, goal) {
    if (!goal || !goal.id) return null;
    const parent = M.goalCategoryParent(data);
    let cat = M.goalCategory(data, goal);
    if (!cat) {
      cat = {
        id: MV.util.uid('cat'), name: goal.name || 'Goal', type: 'expense',
        parentId: parent.id, color: MV.util.colorFromString('goal' + goal.id),
        budgetable: true, system: false, temporary: true, goalId: goal.id
      };
      data.categories.push(cat);
    } else {
      cat.type = 'expense';
      cat.parentId = cat.parentId || parent.id;
      cat.goalId = goal.id;
      cat.temporary = true;
      cat.budgetable = true;
      if (goal.name) cat.name = goal.name;
    }
    goal.categoryId = cat.id;
    return cat;
  };

  M.ensureGoalCategories = function (data) {
    if (!data || !Array.isArray(data.goals)) return data;
    if (!Array.isArray(data.categories)) data.categories = [];
    data.goals.forEach(goal => M.ensureGoalCategory(data, goal));
    data.categories = data.categories.filter(c => !(c.temporary && c.goalId && !data.goals.some(goal => goal.id === c.goalId)));
    return data;
  };

  // Money from this transaction that counts toward the goal. Transfer pairs are
  // counted on the inflow (positive) leg so both sides can carry goalId.
  M.goalInflow = function (data, goal, tx) {
    if (!goal || !tx) return 0;
    if (tx.goalId === goal.id) {
      const amt = MV.util.num(tx.amount);
      if (amt > 0) return MV.util.round2(amt);
      const pair = tx.transferId && (data.transactions || []).find(t => t.id === tx.transferId);
      if (pair && pair.goalId === goal.id) return 0;
      if (amt < 0 && (tx.transferAccountId || tx.transferId)) return MV.util.round2(Math.abs(amt));
      return 0;
    }
    const cat = M.goalCategory(data, goal);
    if (!cat) return 0;
    const rows = Array.isArray(tx.splits) ? tx.splits : [];
    let portion = 0;
    if (!rows.length) {
      if (tx.categoryId === cat.id) portion = MV.util.num(tx.amount);
    } else {
      portion = rows.reduce((s, r) => s + (r.categoryId === cat.id ? MV.util.num(r.amount) : 0), 0);
    }
    if (!portion) return 0;
    return MV.util.round2(Math.abs(portion));
  };

  M.goalTransactions = function (data, goal) {
    const cat = M.goalCategory(data, goal);
    return (data.transactions || []).filter(tx => {
      if (tx.goalId === goal.id) {
        if (MV.util.num(tx.amount) < 0 && tx.transferId) {
          const pair = (data.transactions || []).find(t => t.id === tx.transferId);
          if (pair && pair.goalId === goal.id && MV.util.num(pair.amount) > 0) return false;
        }
        return true;
      }
      if (!cat) return false;
      if (tx.categoryId === cat.id) return true;
      return (tx.splits || []).some(r => r.categoryId === cat.id);
    }).sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
  };

  M.goalSaved = function (data, goal) {
    if (!goal) return 0;
    let total = MV.util.num(goal.starting);
    const counted = new Set();
    M.goalTransactions(data, goal).forEach(tx => {
      if (counted.has(tx.id)) return;
      const inflow = M.goalInflow(data, goal, tx);
      if (!inflow) return;
      if (tx.transferId && counted.has(tx.transferId)) return;
      total += inflow;
      counted.add(tx.id);
      if (tx.transferId) counted.add(tx.transferId);
    });
    (goal.contributions || []).forEach(p => {
      if (p.txId && counted.has(p.txId)) return;
      total += Math.abs(MV.util.num(p.amount));
    });
    return MV.util.round2(Math.max(0, total));
  };

  M.goalRemaining = function (data, goal) {
    return MV.util.round2(Math.max(0, MV.util.num(goal.target) - M.goalSaved(data, goal)));
  };

  M.goalProgress = function (data, goal) {
    const target = MV.util.num(goal.target);
    const saved = M.goalSaved(data, goal);
    if (target <= 0) return saved > 0 ? 1 : 0;
    return MV.util.clamp(saved / target, 0, 1);
  };

  M.goalIsComplete = function (data, goal) {
    const target = MV.util.num(goal.target);
    if (target <= 0) return M.goalSaved(data, goal) > 0;
    return M.goalSaved(data, goal) + 0.005 >= target;
  };

  M.goalTotals = function (data) {
    const goals = data.goals || [];
    let saved = 0, target = 0, complete = 0;
    goals.forEach(g => {
      saved += M.goalSaved(data, g);
      target += MV.util.num(g.target);
      if (M.goalIsComplete(data, g)) complete++;
    });
    return {
      count: goals.length,
      complete: complete,
      active: goals.length - complete,
      saved: MV.util.round2(saved),
      target: MV.util.round2(target),
      remaining: MV.util.round2(Math.max(0, target - saved)),
      progress: target > 0 ? MV.util.clamp(saved / target, 0, 1) : 0
    };
  };

  M.goalOrder = function (data) {
    const goals = (data.goals || []).slice();
    goals.sort((a, b) => {
      const ac = M.goalIsComplete(data, a) ? 1 : 0, bc = M.goalIsComplete(data, b) ? 1 : 0;
      if (ac !== bc) return ac - bc;
      const rem = M.goalRemaining(data, a) - M.goalRemaining(data, b);
      if (rem) return rem;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return goals;
  };

  M.goalFocus = function (data) {
    return M.goalOrder(data).find(g => !M.goalIsComplete(data, g)) || null;
  };

  // Goals linked to this savings account first, then unlinked, then the rest.
  M.goalsForSavingsAccount = function (data, accountId) {
    const goals = (data.goals || []).slice();
    const rank = g => g.accountId === accountId ? 0 : g.accountId ? 2 : 1;
    goals.sort((a, b) => {
      const r = rank(a) - rank(b);
      if (r) return r;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    return goals;
  };

  M.goalEta = function (data, goal) {
    const saved = M.goalSaved(data, goal);
    const remaining = MV.util.round2(Math.max(0, MV.util.num(goal.target) - saved));
    if (remaining <= 0.005) return { months: 0, date: MV.util.toISO(new Date()), remaining: 0 };
    const monthly = MV.util.num(goal.monthly);
    if (monthly <= 0) return { months: null, date: goal.targetDate || null, remaining: remaining };
    const months = Math.ceil(remaining / monthly);
    const dt = new Date();
    const date = MV.util.toISO(new Date(dt.getFullYear(), dt.getMonth() + months, dt.getDate()));
    return { months: months, date: date, remaining: remaining };
  };

  M.goalEncouragement = function (data, goal) {
    const pct = M.goalProgress(data, goal) * 100;
    const activity = (goal.contributions || []).length + M.goalTransactions(data, goal).length;
    if (M.goalIsComplete(data, goal)) return '🎉 Goal reached! You did it — enjoy this win.';
    if (!activity && MV.util.num(goal.starting) <= 0) return '🌱 Fresh goal! Add your first deposit and watch it grow.';
    if (pct >= 90) return '🔥 So close — the finish line is in sight.';
    if (pct >= 75) return '🚀 75% funded. Keep stacking!';
    if (pct >= 50) return '💪 Over halfway — this goal is getting real.';
    if (pct >= 25) return '🌟 Nice momentum. Every deposit counts.';
    return '👏 Great start — small consistent deposits add up.';
  };

  /* ---------- bills / scheduled expenses ---------- */
  // Return bill occurrences within [fromISO, toISO] using the same cadence logic as pay schedules.
  M.billOccurrences = function (data, fromISO, toISO) {
    const out = [];
    (data.bills || []).forEach(b => {
      if (b.active === false) return;
      M.expandSchedule({ nextDate: b.nextDate, frequency: b.frequency, dates: b.dates }, fromISO, toISO).forEach(date => {
        out.push({ bill: b, date: date, amount: MV.util.num(b.amount) });
      });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  };
  M.monthBills = function (data, monthKey) {
    const { from, to } = M.monthRange(monthKey);
    return M.billOccurrences(data, from, to);
  };

  /* ---------- pay schedule expansion ---------- */
  // Return ISO dates of paycheck occurrences within [fromISO, toISO]
  M.expandSchedule = function (schedule, fromISO, toISO) {
    const from = MV.util.parseDate(fromISO), to = MV.util.parseDate(toISO);
    if (!from || !to) return [];
    const out = [];
    const start = MV.util.parseDate(schedule.nextDate || schedule.startDate) || from;
    const freq = schedule.frequency;
    if (freq === 'custom') {
      (schedule.dates || []).forEach(d => { const dt = MV.util.parseDate(d); if (dt && dt >= from && dt <= to) out.push(MV.util.toISO(dt)); });
      return out.sort();
    }
    if (freq === 'semimonthly') {
      const y = from.getFullYear();
      for (let yy = from.getFullYear() - 0; yy <= to.getFullYear(); yy++) {
        [1, 15].forEach(day => { const d = new Date(yy, from.getMonth(), day); });
      }
      // walk months between
      let cur = new Date(from.getFullYear(), from.getMonth(), 1);
      while (cur <= to) {
        [1, 15].forEach(day => {
          const d = new Date(cur.getFullYear(), cur.getMonth(), day);
          if (d >= from && d <= to) out.push(MV.util.toISO(d));
        });
        cur = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
      }
      return out.sort();
    }
    let stepDays, stepMonths = 0;
    if (freq === 'weekly') stepDays = 7;
    else if (freq === 'biweekly') stepDays = 14;
    else if (freq === 'monthly') stepMonths = 1;
    else if (freq === 'quarterly') stepMonths = 3;
    else if (freq === 'annual') stepMonths = 12;
    else stepDays = 30;

    let cur = new Date(start);
    // normalize to first occurrence on/after the from date
    let guard = 0;
    if (stepMonths) {
      while (cur < from && guard++ < 4000) cur = new Date(cur.getFullYear(), cur.getMonth() + stepMonths, cur.getDate());
    } else {
      while (cur < from && guard++ < 4000) cur = MV.util.addDays(cur, stepDays);
    }
    guard = 0;
    while (cur <= to && guard++ < 4000) {
      if (cur >= from) out.push(MV.util.toISO(cur));
      cur = stepMonths ? new Date(cur.getFullYear(), cur.getMonth() + stepMonths, cur.getDate()) : MV.util.addDays(cur, stepDays);
    }
    return out;
  };

  /* ---------- integrity / maintenance ---------- */
  M.recalcAllBalances = function (data) {
    // Balances are derived on the fly; this exists for a "verify" action.
    return true;
  };
  M.findDuplicates = function (data) {
    const seen = new Map(); const dups = [];
    data.transactions.forEach(t => {
      const k = [t.accountId, t.date, MV.util.round2(t.amount), (t.payeeName || '').toLowerCase(), t.memo || ''].join('|');
      if (seen.has(k)) dups.push(t); else seen.set(k, t);
    });
    return dups;
  };
})(window);
