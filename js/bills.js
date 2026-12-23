(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const B = MV.bills = {};

  const LOOKBACK_DAYS = 37;

  function normalize(value) {
    return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function addedDates(bill) {
    if (!Array.isArray(bill.addedDates)) bill.addedDates = [];
    return bill.addedDates;
  }

  B.existingTransaction = function (data, bill, date) {
    if (!data || !bill || !date) return null;
    const txs = data.transactions || [];
    const linked = txs.find(tx => tx.billId === bill.id && tx.billDate === date);
    if (linked) return linked;

    const amount = Math.abs(U.num(bill.amount));
    if (!amount) return null;
    const billName = normalize(bill.name);

    return txs.find(tx => {
      if (tx.date !== date) return false;
      if (Math.abs(Math.abs(U.num(tx.amount)) - amount) > 0.005) return false;
      if (bill.accountId && tx.accountId !== bill.accountId) return false;
      if (tx.transferAccountId || (tx.splits && tx.splits.length)) return false;

      const payee = normalize(tx.payeeName);
      if (billName && payee && (payee.indexOf(billName) >= 0 || billName.indexOf(payee) >= 0)) return true;
      if (bill.categoryId && tx.categoryId === bill.categoryId) return true;
      const memo = normalize(tx.memo);
      return !!(billName && memo.indexOf(billName) >= 0);
    }) || null;
  };

  B.isRecorded = function (data, bill, date) {
    return !!(B.existingTransaction(data, bill, date) || addedDates(bill).indexOf(date) >= 0);
  };

  B.transactionContext = function (data, bill, date) {
    const accountId = (bill.accountId && M.account(data, bill.accountId))
      ? bill.accountId
      : ((data.accounts && data.accounts[0] && data.accounts[0].id) || '');
    return {
      accountId: accountId,
      date: date,
      payeeName: bill.name || 'Bill',
      amount: U.round2(-Math.abs(U.num(bill.amount))),
      categoryId: bill.categoryId || '',
      memo: bill.notes ? bill.notes : ('Bill: ' + (bill.name || '')),
      billId: bill.id,
      billDate: date
    };
  };

  B.createTransaction = function (data, bill, date) {
    if (!data || !bill || !date) return null;
    if (!data.accounts || !data.accounts.length) return null;
    if (B.existingTransaction(data, bill, date) || addedDates(bill).indexOf(date) >= 0) return null;

    const amount = Math.abs(U.num(bill.amount));
    if (!amount) return null;

    const accountId = (bill.accountId && M.account(data, bill.accountId))
      ? bill.accountId
      : data.accounts[0].id;
    const tx = {
      id: U.uid('tx'),
      accountId: accountId,
      date: date,
      payeeName: bill.name || 'Bill',
      payeeId: null,
      memo: bill.notes ? bill.notes : ('Bill: ' + (bill.name || '')),
      amount: U.round2(-amount),
      categoryId: bill.categoryId || null,
      transferAccountId: null,
      billId: bill.id,
      billDate: date,
      goalId: null,
      splits: [],
      cleared: 'uncleared',
      receiptId: null,
      createdAt: new Date().toISOString(),
      source: 'bill'
    };
    if (!Array.isArray(data.transactions)) data.transactions = [];
    data.transactions.push(tx);
    addedDates(bill).push(date);
    return tx;
  };

  B.syncDue = function (data, todayISO, options) {
    const result = { added: [], skipped: 0 };
    if (!data || !data.accounts || !data.accounts.length) return result;

    const today = todayISO || U.todayISO();
    const parsedToday = U.parseDate(today) || new Date();
    const lookback = options && options.lookbackDays != null ? options.lookbackDays : LOOKBACK_DAYS;
    const from = U.toISO(U.addDays(parsedToday, -lookback));
    const occurrences = M.billOccurrences(data, from, today);

    occurrences.forEach(occurrence => {
      if (B.createTransaction(data, occurrence.bill, occurrence.date)) result.added.push(occurrence);
      else result.skipped++;
    });
    return result;
  };

  B.openTransaction = function (bill, date, host) {
    const data = MV.store.data;
    if (!data.accounts || !data.accounts.length) {
      U.toast('Add an account before recording bill transactions', 'warn');
      return;
    }
    const existing = B.existingTransaction(data, bill, date);
    const done = () => { if (host) MV.views.renderTransactions(host); };
    MV.ledger.txModal(existing || B.transactionContext(data, bill, date), done);
  };

})(window);
