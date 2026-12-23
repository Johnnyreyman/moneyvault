/* Headless smoke tests (run: node test/run.js) */
'use strict';
const assert = require('assert');
const path = require('path');

global.window = global;
global.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add(){}, remove(){} }, addEventListener(){}, appendChild(){}, replaceChildren(){}, setAttribute(){} }), head: { appendChild(){} } };

const BASE = path.join(__dirname, '..', 'js');
['util', 'crypto', 'model', 'bills', 'csv'].forEach(m => require(path.join(BASE, m + '.js')));

const MV = global.MV;
const { util: U, crypto: C, model: M } = MV;

let passed = 0, failed = 0;
async function ok(name, fn) {
  try { await fn(); passed++; console.log('  ✔ ' + name); }
  catch (e) { failed++; console.error('  ✘ ' + name + ' :: ' + (e && e.message)); }
}

(async () => {
  console.log('crypto:');
  await ok('key derivation + AES-GCM roundtrip', async () => {
    const data = { hello: 'world', n: [1, 2, 3], meta: { name: 'T' } };
    const v = await C.encryptVault(data, 'correct horse battery staple');
    assert.ok(v.magic === 'MVLT');
    assert.ok(v.payload && v.header.salt && v.header.iv);
    const out = await C.decryptVault(v, 'correct horse battery staple');
    assert.deepStrictEqual(out.hello, 'world');
    assert.deepStrictEqual(out.n, [1, 2, 3]);
  });
  await ok('wrong password rejected', async () => {
    const v = await C.encryptVault({ meta: {} }, 'password-a');
    let threw = null;
    try { await C.decryptVault(v, 'password-b'); } catch (e) { threw = e; }
    assert.ok(threw && threw.code === 'BAD_PASSWORD');
  });
  await ok('tampered payload rejected', async () => {
    const v = await C.encryptVault({ meta: {} }, 'pw');
    const b = C.b64ToBytes(v.payload); b[10] ^= 0xff;
    v.payload = C.bytesToB64(b);
    let threw = false;
    try { await C.decryptVault(v, 'pw'); } catch (e) { threw = true; }
    assert.ok(threw);
  });
  await ok('vault text serialize/parse', async () => {
    const v = await C.encryptVault({ meta: { name: 'X' } }, 'pw');
    const v2 = C.parseVaultText(C.serializeVault(v));
    assert.ok(C.isVaultObject(v2));
    assert.strictEqual(v2.header.name, 'X');
  });
  await ok('vault text tolerates trailing bytes', async () => {
    const v = await C.encryptVault({ meta: { name: 'X' } }, 'pw');
    const text = C.serializeVault(v) + 'bGVmdG92ZXI="\n}';
    const v2 = C.parseVaultText(text);
    assert.ok(C.isVaultObject(v2));
    assert.strictEqual(v2.header.name, 'X');
  });
  await ok('password strength labels', () => {
    assert.ok(C.passwordStrength('abc123defgHIJ!?').score >= 4);
    assert.ok(C.passwordStrength('123').score <= 2);
  });

  console.log('model:');
  await ok('default data shape', () => {
    const d = M.defaultData('Test');
    assert.strictEqual(d.accounts.length, 0);
    assert.ok(d.categories.length > 40);
    assert.ok(M.categoriesByType(d, 'expense').length > 0);
    assert.strictEqual(d.meta.wizardComplete, false);
  });
  await ok('account balance + cleared + cutoff', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'A1', type: 'checking', openingBalance: 100, openingDate: '2026-01-01', closed: false, name: 'C' });
    d.transactions.push({ id: 'T1', accountId: 'A1', date: '2026-02-01', amount: 50, cleared: 'cleared' });
    d.transactions.push({ id: 'T2', accountId: 'A1', date: '2026-03-01', amount: -20, cleared: 'uncleared' });
    assert.strictEqual(M.accountBalance(d, 'A1'), 130);
    assert.strictEqual(M.accountClearedBalance(d, 'A1'), 50);
    assert.strictEqual(M.accountBalance(d, 'A1', '2026-01-31'), 100);
  });
  await ok('month totals are transfer-neutral', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'A', type: 'checking', openingBalance: 0, openingDate: '2026-01-01', closed: false, name: 'A' });
    d.transactions.push({ id: 't1', accountId: 'A', date: '2026-05-05', amount: 1000, categoryId: M.categoriesByType(d, 'income')[0].id, cleared: 'cleared' });
    d.transactions.push({ id: 't2', accountId: 'A', date: '2026-05-06', amount: -300, categoryId: M.categoriesByType(d, 'expense')[0].id, cleared: 'cleared' });
    d.transactions.push({ id: 't3', accountId: 'A', date: '2026-05-07', amount: -50, transferAccountId: 'X', cleared: 'cleared' });
    const t = M.monthTotals(d, '2026-05');
    assert.strictEqual(t.income, 1000);
    assert.strictEqual(t.expense, 300);
    assert.strictEqual(t.net, 700);
  });
  await ok('net worth assets/liabilities', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'a', type: 'checking', openingBalance: 500, openingDate: '2026-01-01', closed: false, name: 'a' });
    d.accounts.push({ id: 'c', type: 'credit', openingBalance: -200, openingDate: '2026-01-01', closed: false, name: 'c' });
    const nw = M.netWorth(d);
    assert.strictEqual(nw.assets, 500);
    assert.strictEqual(nw.liabilities, 200);
    assert.strictEqual(nw.net, 300);
  });
  await ok('schedule expansion: biweekly & semimonthly', () => {
    const s = { frequency: 'biweekly', nextDate: '2026-10-01', amount: 100 };
    assert.deepStrictEqual(M.expandSchedule(s, '2026-10-01', '2026-10-31'), ['2026-10-01', '2026-10-15', '2026-10-29']);
    const s2 = { frequency: 'semimonthly', nextDate: '2026-10-01', amount: 100 };
    assert.deepStrictEqual(M.expandSchedule(s2, '2026-10-01', '2026-10-31'), ['2026-10-01', '2026-10-15']);
    assert.strictEqual(M.expandSchedule(s2, '2026-11-01', '2026-11-30').length, 2);
  });
  await ok('custom schedule dates', () => {
    const s = { frequency: 'custom', dates: ['2026-11-05', '2026-11-20'], amount: 50 };
    assert.deepStrictEqual(M.expandSchedule(s, '2026-11-01', '2026-11-30'), ['2026-11-05', '2026-11-20']);
  });
  await ok('category spend includes children', () => {
    const d = M.defaultData('T');
    const parent = M.topExpenseCategories(d)[0];
    const child = d.categories.find(c => c.parentId === parent.id);
    d.transactions.push({ id: 'x', accountId: 'a', date: '2026-06-10', amount: -80, categoryId: child.id, cleared: 'cleared' });
    assert.strictEqual(M.categorySpend(d, parent.id, '2026-06-01', '2026-06-30'), 80);
  });
  await ok('split helpers: totals, names and category spend', () => {
    const d = M.defaultData('T');
    const parent = M.topExpenseCategories(d)[0];
    const child = d.categories.find(c => c.parentId === parent.id);
    const other = M.topExpenseCategories(d)[1];
    const tx = {
      id: 'sp', accountId: 'a', date: '2026-07-04', amount: -90, categoryId: null, cleared: 'cleared',
      splits: [
        { categoryId: child.id, amount: -30, memo: 'rent part' },
        { categoryId: other.id, amount: -60, memo: '' }
      ]
    };
    d.transactions.push(tx);
    assert.strictEqual(M.txSplitRows(tx).length, 2);
    assert.strictEqual(M.txSplitTotal(tx), -90);
    assert.strictEqual(M.txSplitAbsTotal(tx), 90);
    assert.strictEqual(M.txCategoryLabel(d, tx), 'Split (2)');
    assert.ok(M.txCategorySummary(d, tx).indexOf(parent.name) >= 0);
    assert.ok(M.txCategorySummary(d, tx).indexOf(other.name) >= 0);
    assert.strictEqual(M.txSplitMemos(tx).length, 1);
    assert.strictEqual(M.categorySpend(d, parent.id, '2026-07-01', '2026-07-31'), 30);
    assert.strictEqual(M.categorySpend(d, other.id, '2026-07-01', '2026-07-31'), 60);
    assert.strictEqual(M.categorySpend(d, parent.id, '2026-01-01', '2026-01-31'), 0);
  });
  await ok('split totals reconcile with the transaction amount', () => {
    const d = M.defaultData('T');
    const cat = M.topExpenseCategories(d)[0];
    const tx = { id: 'sp2', accountId: 'a', date: '2026-07-04', amount: -40, categoryId: null, cleared: 'cleared', splits: [{ categoryId: cat.id, amount: -40, memo: '' }] };
    d.transactions.push(tx);
    assert.strictEqual(Math.abs(M.txSplitTotal(tx)), Math.abs(U.num(tx.amount)));
    assert.strictEqual(M.accountBalance(d, 'a'), 0);
  });
  await ok('account portions for splits across accounts', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'A1', type: 'checking', openingBalance: 0, openingDate: '2026-01-01', closed: false, name: 'Checking' });
    d.accounts.push({ id: 'A2', type: 'credit', openingBalance: 0, openingDate: '2026-01-01', closed: false, name: 'Visa' });
    const cat = M.topExpenseCategories(d)[0];
    const tx = {
      id: 'spx', accountId: 'A1', date: '2026-08-01', amount: -100, categoryId: null, cleared: 'cleared',
      splits: [
        { accountId: 'A1', categoryId: cat.id, amount: -70, memo: '' },
        { accountId: 'A2', categoryId: null, amount: -30, memo: 'share' }
      ]
    };
    d.transactions.push(tx);
    assert.deepStrictEqual(M.txPortionAccountIds(d, tx).sort(), ['A1', 'A2'].sort());
    assert.strictEqual(M.txPortionAmount(d, tx, 'A1'), -70);
    assert.strictEqual(M.txPortionAmount(d, tx, 'A2'), -30);
    const names = M.txAccountNames(d, tx);
    assert.ok(names.indexOf('Checking') >= 0 && names.indexOf('Visa') >= 0);
    assert.strictEqual(M.accountBalance(d, 'A1'), -70);
    assert.strictEqual(M.accountBalance(d, 'A2'), -30);
    assert.strictEqual(M.transactionsForAccount(d, 'A1').length, 1);
    assert.strictEqual(M.transactionsForAccount(d, 'A2').length, 1);
    assert.ok(M.txCategorySummary(d, tx, 'A1').indexOf(cat.name) >= 0);
    assert.strictEqual(M.txCategorySummary(d, tx, 'A2'), 'Split');
  });
  await ok('category options expose children with parent prefix', () => {
    const d = M.defaultData('T');
    const opts = M.categoryOptions(d, 'expense');
    assert.ok(opts.length >= 30);
    assert.ok(opts.every(o => o.type === 'expense' && o.id && o.label));
    assert.ok(opts.some(o => o.label.indexOf(': ') > 0));
  });

  console.log('debts:');
  await ok('default data includes an empty debts list', () => {
    const d = M.defaultData('T');
    assert.ok(Array.isArray(d.debts));
    assert.strictEqual(d.debts.length, 0);
  });
  await ok('debt categories are created under Debt and reused on edit', () => {
    const d = M.defaultData('T');
    const debt = { id: 'd1', name: 'Visa', payments: [] };
    d.debts.push(debt);
    const cat = M.ensureDebtCategory(d, debt);
    assert.ok(cat && cat.id);
    assert.strictEqual(debt.categoryId, cat.id);
    assert.strictEqual(M.category(d, cat.parentId).name, 'Debt');
    assert.strictEqual(d.categories.filter(c => c.debtId === 'd1').length, 1);
    debt.name = 'Visa Rewards';
    const again = M.ensureDebtCategory(d, debt);
    assert.strictEqual(again.id, cat.id);
    assert.strictEqual(again.name, 'Visa Rewards');
    assert.strictEqual(d.categories.filter(c => c.debtId === 'd1').length, 1);
  });
  await ok('debt transactions include direct and split category rows', () => {
    const d = M.defaultData('T');
    const debt = { id: 'd1', name: 'Visa', payments: [] };
    d.debts.push(debt);
    const cat = M.ensureDebtCategory(d, debt);
    d.transactions.push({ id: 't1', accountId: 'A', date: '2026-01-02', amount: -20, categoryId: cat.id, splits: [] });
    d.transactions.push({ id: 't2', accountId: 'A', date: '2026-01-03', amount: -5, categoryId: null, splits: [{ categoryId: cat.id, amount: -5 }] });
    d.transactions.push({ id: 't3', accountId: 'A', date: '2026-01-04', amount: -5, categoryId: null, splits: [] });
    assert.deepStrictEqual(M.debtTransactions(d, debt).map(t => t.id).sort(), ['t1', 't2']);
    assert.strictEqual(M.debtTransactionAmount(d, debt, d.transactions[0]), -20);
    assert.strictEqual(M.debtTransactionAmount(d, debt, d.transactions[1]), -5);
    assert.strictEqual(M.debtTransactionAmount(d, debt, d.transactions[2]), 0);
  });
  await ok('sanitizeData prunes orphaned debt categories', () => {
    const d = M.defaultData('T');
    const debt = { id: 'd1', name: 'Visa', payments: [] };
    d.debts.push(debt);
    const cat = M.ensureDebtCategory(d, debt);
    d.debts = [];
    M.sanitizeData(d);
    assert.ok(!d.categories.some(c => c.id === cat.id));
  });
  await ok('debt balance + paid + progress derive from payments', () => {
    const debt = { id: 'd1', name: 'Visa', originalBalance: 1000, balance: 700, payments: [{ id: 'p1', amount: 250 }, { id: 'p2', amount: 50 }] };
    assert.strictEqual(M.debtPaid(debt), 300);
    assert.strictEqual(M.debtPaidDown(debt), 300);
    assert.strictEqual(M.debtProgress(debt), 0.3);
    assert.ok(!M.debtIsPaidOff(debt));
    debt.balance = 0;
    assert.strictEqual(M.debtProgress(debt), 1);
    assert.ok(M.debtIsPaidOff(debt));
  });
  await ok('debt totals aggregate balances and progress', () => {
    const d = M.defaultData('T');
    d.debts.push({ id: 'a', name: 'A', originalBalance: 500, balance: 300, payments: [] });
    d.debts.push({ id: 'b', name: 'B', originalBalance: 100, balance: 0, payments: [{ id: 'p', amount: 100 }] });
    const t = M.debtTotals(d);
    assert.strictEqual(t.count, 2);
    assert.strictEqual(t.balance, 300);
    assert.strictEqual(t.original, 600);
    assert.strictEqual(t.paid, 300);
    assert.strictEqual(t.paidOff, 1);
    assert.strictEqual(t.active, 1);
    assert.strictEqual(t.progress, 0.5);
  });
  await ok('snowball orders smallest balance first, paid-off last', () => {
    const d = M.defaultData('T');
    d.debts.push({ id: 'big', name: 'Big', balance: 5000, originalBalance: 5000, interestRate: 5 });
    d.debts.push({ id: 'small', name: 'Small', balance: 200, originalBalance: 200, interestRate: 29 });
    d.debts.push({ id: 'done', name: 'Done', balance: 0, originalBalance: 300, interestRate: 10 });
    const order = M.snowballOrder(d, 'snowball').map(x => x.id);
    assert.deepStrictEqual(order, ['small', 'big', 'done']);
    assert.strictEqual(M.debtFocus(d, 'snowball').id, 'small');
    const avalanche = M.snowballOrder(d, 'avalanche').map(x => x.id);
    assert.strictEqual(avalanche[0], 'small');
    assert.strictEqual(avalanche[2], 'done');
  });
  await ok('payoff plan snowballs freed minimums and returns a debt-free date', () => {
    const d = M.defaultData('T');
    d.debts.push({ id: 's', name: 'Small', balance: 100, originalBalance: 100, interestRate: 0, minimumPayment: 50 });
    d.debts.push({ id: 'l', name: 'Large', balance: 300, originalBalance: 300, interestRate: 0, minimumPayment: 50 });
    const plan = M.debtPayoffPlan(d, 0, 'snowball');
    assert.strictEqual(plan.monthlyBudget, 100);
    assert.deepStrictEqual(plan.order.map(o => o.id), ['s', 'l']);
    assert.ok(plan.months <= 4);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(plan.debtFreeDate));
  });
  await ok('encouragement copy reacts to progress and payoff', () => {
    assert.ok(M.debtEncouragement({ balance: 0, originalBalance: 100, payments: [{ id: 'p', amount: 100 }] }).indexOf('Paid off') >= 0);
    assert.ok(M.debtEncouragement({ balance: 100, originalBalance: 100, payments: [] }).length > 0);
  });

  console.log('goals:');
  await ok('default data includes an empty goals list', () => {
    const d = M.defaultData('T');
    assert.ok(Array.isArray(d.goals));
    assert.strictEqual(d.goals.length, 0);
  });
  await ok('goal categories are created under Goals and reused on edit', () => {
    const d = M.defaultData('T');
    const goal = { id: 'g1', name: 'Emergency', contributions: [] };
    d.goals.push(goal);
    const cat = M.ensureGoalCategory(d, goal);
    assert.ok(cat && cat.id);
    assert.strictEqual(goal.categoryId, cat.id);
    assert.strictEqual(M.category(d, cat.parentId).name, 'Goals');
    assert.strictEqual(d.categories.filter(c => c.goalId === 'g1').length, 1);
    goal.name = 'Rainy day';
    const again = M.ensureGoalCategory(d, goal);
    assert.strictEqual(again.id, cat.id);
    assert.strictEqual(again.name, 'Rainy day');
    assert.strictEqual(d.categories.filter(c => c.goalId === 'g1').length, 1);
  });
  await ok('savings transfer goalId counts once and category links count', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'chk', name: 'Checking', type: 'checking' });
    d.accounts.push({ id: 'sav', name: 'Savings', type: 'savings' });
    const goal = { id: 'g1', name: 'Emergency', target: 1000, starting: 100, contributions: [], categoryId: null };
    d.goals.push(goal);
    const cat = M.ensureGoalCategory(d, goal);
    d.transactions.push({ id: 'out', accountId: 'chk', date: '2026-02-01', amount: -200, transferAccountId: 'sav', transferId: 'inn', goalId: 'g1', categoryId: null, splits: [] });
    d.transactions.push({ id: 'inn', accountId: 'sav', date: '2026-02-01', amount: 200, transferAccountId: 'chk', transferId: 'out', goalId: 'g1', categoryId: null, splits: [] });
    d.transactions.push({ id: 'cat', accountId: 'chk', date: '2026-02-02', amount: -40, categoryId: cat.id, splits: [] });
    d.transactions.push({ id: 'other', accountId: 'chk', date: '2026-02-03', amount: -10, categoryId: null, splits: [] });
    assert.deepStrictEqual(M.goalTransactions(d, goal).map(t => t.id).sort(), ['cat', 'inn']);
    assert.strictEqual(M.goalInflow(d, goal, d.transactions[0]), 0);
    assert.strictEqual(M.goalInflow(d, goal, d.transactions[1]), 200);
    assert.strictEqual(M.goalSaved(d, goal), 340);
    assert.strictEqual(M.goalRemaining(d, goal), 660);
    assert.strictEqual(M.goalProgress(d, goal), 0.34);
    assert.ok(M.isSavingsAccount(d, 'sav'));
    assert.ok(!M.isSavingsAccount(d, 'chk'));
  });
  await ok('manual deposits count unless the linked transfer is already counted', () => {
    const d = M.defaultData('T');
    const goal = { id: 'g1', name: 'Vacation', target: 500, starting: 0, contributions: [{ id: 'c1', amount: 50 }, { id: 'c2', amount: 25, txId: 'inn' }] };
    d.goals.push(goal);
    d.transactions.push({ id: 'inn', accountId: 'sav', date: '2026-03-01', amount: 25, goalId: 'g1', splits: [] });
    assert.strictEqual(M.goalSaved(d, goal), 75);
  });
  await ok('sanitizeData prunes orphaned goal categories and stale goal ids', () => {
    const d = M.defaultData('T');
    const goal = { id: 'g1', name: 'Emergency', contributions: [] };
    d.goals.push(goal);
    const cat = M.ensureGoalCategory(d, goal);
    d.transactions.push({ id: 't', goalId: 'g1', amount: 10, splits: [] });
    d.goals = [];
    M.sanitizeData(d);
    assert.ok(Array.isArray(d.goals));
    assert.ok(!d.categories.some(c => c.id === cat.id));
    assert.strictEqual(d.transactions[0].goalId, null);
  });
  await ok('goal totals, order, and eta', () => {
    const d = M.defaultData('T');
    d.goals.push({ id: 'a', name: 'A', target: 500, starting: 100, monthly: 100, contributions: [] });
    d.goals.push({ id: 'b', name: 'B', target: 100, starting: 100, monthly: 0, contributions: [] });
    const t = M.goalTotals(d);
    assert.strictEqual(t.count, 2);
    assert.strictEqual(t.saved, 200);
    assert.strictEqual(t.target, 600);
    assert.strictEqual(t.complete, 1);
    assert.strictEqual(t.active, 1);
    assert.strictEqual(t.remaining, 400);
    assert.deepStrictEqual(M.goalOrder(d).map(g => g.id), ['a', 'b']);
    assert.strictEqual(M.goalFocus(d).id, 'a');
    const eta = M.goalEta(d, d.goals[0]);
    assert.strictEqual(eta.months, 4);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(eta.date));
    assert.ok(M.goalEncouragement(d, d.goals[1]).indexOf('Goal reached') >= 0);
  });
  await ok('goals for a savings account prefer the linked goal', () => {
    const d = M.defaultData('T');
    d.goals.push({ id: 'other', name: 'Other', accountId: 's2' });
    d.goals.push({ id: 'free', name: 'Free' });
    d.goals.push({ id: 'mine', name: 'Mine', accountId: 's1' });
    assert.deepStrictEqual(M.goalsForSavingsAccount(d, 's1').map(g => g.id), ['mine', 'free', 'other']);
  });

  console.log('bills:');
  function billData() {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'a', name: 'Checking', type: 'checking' });
    return d;
  }
  function bill(id, name, amount, nextDate) {
    return { id: id, name: name, amount: amount, accountId: 'a', categoryId: null, frequency: 'monthly', nextDate: nextDate, notes: '', active: true, addedDates: [] };
  }
  await ok('bill transaction is stored as a negative ledger entry and not duplicated', () => {
    const d = billData();
    const b = bill('b1', 'Internet', 60, '2026-11-22');
    d.bills.push(b);
    const tx = MV.bills.createTransaction(d, b, '2026-11-22');
    assert.ok(tx);
    assert.strictEqual(tx.amount, -60);
    assert.strictEqual(tx.accountId, 'a');
    assert.strictEqual(tx.payeeName, 'Internet');
    assert.strictEqual(tx.billId, 'b1');
    assert.strictEqual(tx.billDate, '2026-11-22');
    assert.strictEqual(MV.bills.isRecorded(d, b, '2026-11-22'), true);
    assert.strictEqual(MV.bills.createTransaction(d, b, '2026-11-22'), null);
    assert.strictEqual(d.transactions.length, 1);
  });
  await ok('a matching manual transaction prevents an automatic bill entry', () => {
    const d = billData();
    const b = bill('b1', 'Internet', 60, '2026-11-22');
    d.bills.push(b);
    d.transactions.push({
      id: 'manual', accountId: 'a', date: '2026-11-22', payeeName: 'internet service',
      memo: '', amount: -60, categoryId: null, transferAccountId: null, splits: []
    });
    assert.strictEqual(MV.bills.existingTransaction(d, b, '2026-11-22').id, 'manual');
    assert.strictEqual(MV.bills.createTransaction(d, b, '2026-11-22'), null);
    assert.strictEqual(d.transactions.length, 1);
  });
  await ok('syncDue adds only due occurrences and is idempotent', () => {
    const d = billData();
    d.bills.push(bill('due', 'Rent', 900, '2026-11-22'));
    d.bills.push(bill('later', 'Netflix', 15, '2026-11-23'));
    const first = MV.bills.syncDue(d, '2026-11-22', { lookbackDays: 37 });
    assert.deepStrictEqual(first.added.map(o => o.bill.id), ['due']);
    assert.strictEqual(d.transactions.length, 1);
    assert.deepStrictEqual(d.bills[0].addedDates, ['2026-11-22']);
    const second = MV.bills.syncDue(d, '2026-11-22', { lookbackDays: 37 });
    assert.strictEqual(second.added.length, 0);
    assert.strictEqual(second.skipped, 1);
    assert.strictEqual(d.transactions.length, 1);
  });
  await ok('sanitizeData keeps bill links and clears links to deleted bills', () => {
    const d = billData();
    const b = bill('b1', 'Rent', 900, '2026-11-22');
    d.bills.push(b);
    const tx = MV.bills.createTransaction(d, b, '2026-11-22');
    M.sanitizeData(d);
    assert.strictEqual(tx.billId, 'b1');
    assert.deepStrictEqual(b.addedDates, ['2026-11-22']);
    d.bills = [];
    M.sanitizeData(d);
    assert.strictEqual(tx.billId, null);
    assert.strictEqual(tx.billDate, null);
  });

  console.log('util:');
  await ok('U.el treats a node passed in place of attributes as a child', () => {
    const origCreate = document.createElement;
    document.createElement = (tag) => ({
      tag, attrs: [], kids: [], style: {}, classList: { add() {}, remove() {} }, addEventListener() {},
      appendChild(c) { this.kids.push(c); }, replaceChildren() {}, setAttribute(k) { this.attrs.push(k); }
    });
    try {
      const child = { nodeType: 1, tagName: 'SPAN' };
      const el = U.el('td', child);
      assert.deepStrictEqual(el.attrs, []);
      assert.strictEqual(el.kids.length, 1);
      assert.strictEqual(el.kids[0], child);
    } finally {
      document.createElement = origCreate;
    }
  });

  console.log('csv:');
  await ok('delimiter + role detection from headers', () => {
    const csv = 'Date,Description,Debit,Credit\n2026-10-01,Starbucks,6.20,\n2026-10-02,Payroll,,1400.00\n';
    const a = MV.csv.analyze(csv);
    assert.strictEqual(a.roles[0].role, 'date');
    assert.strictEqual(a.roles[1].role, 'payee');
    assert.strictEqual(a.roles[2].role, 'debit');
    assert.strictEqual(a.roles[3].role, 'credit');
  });
  await ok('convert debit/credit => signed amounts', () => {
    const csv = 'Date,Description,Debit,Credit\n10/01/2026,Starbucks,6.20,\n10/02/2026,Payroll,,1400.00\n';
    const a = MV.csv.analyze(csv);
    const r = MV.csv.convert(a, { 0: 'date', 1: 'payee', 2: 'debit', 3: 'credit' }, { dateFormats: ['auto'] });
    assert.strictEqual(r.transactions.length, 2);
    assert.strictEqual(r.transactions[0].amount, -6.2);
    assert.strictEqual(r.transactions[1].amount, 1400);
    assert.strictEqual(r.transactions[0].date, '2026-10-01');
  });
  await ok('semicolon delimiters + comma decimals', () => {
    const csv = 'Date;Payee;Amount\n2026-01-05;Lidl;-12,50\n2026-01-06;Salary;2000,00\n';
    const a = MV.csv.analyze(csv);
    const r = MV.csv.convert(a, { 0: 'date', 1: 'payee', 2: 'amount' }, { dateFormats: ['auto'] });
    assert.ok(r.transactions.length === 2);
    assert.strictEqual(r.transactions[0].amount, -12.5);
  });
  await ok('D/M/Y ambiguity resolves by day>12', () => {
    assert.strictEqual(MV.csv.parseImportDate('13/01/2026', { dateFormats: ['auto'] }), '2026-01-13');
  });
  await ok('export round-trip', () => {
    const d = M.defaultData('T');
    d.accounts.push({ id: 'a', type: 'checking', openingBalance: 0, openingDate: '2026-01-01', closed: false, name: 'a' });
    d.transactions.push({ id: 't', accountId: 'a', date: '2026-01-02', payeeName: 'X', amount: -10, categoryId: null, memo: 'hi', cleared: 'uncleared' });
    const s = MV.csv.exportTransactions(d, d.transactions);
    assert.ok(s.includes('X'));
    assert.ok(s.includes('-10.00'));
  });

  console.log('\nResult: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();