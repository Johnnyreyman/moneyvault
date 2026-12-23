/* ============================================================
   debts.js — friendly debt payoff tracker with the Dave Ramsey
   "debt snowball" (smallest balance first) and an avalanche option.
   Each debt card expands to reveal the payments logged against it.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const D = MV.debts = {};

  D.state = { method: 'snowball', extra: 0, expanded: {} };

  D.render = function (host) {
    const d = MV.store.data;
    if (!Array.isArray(d.debts)) d.debts = [];
    host.replaceChildren();

    host.appendChild(U.el('div', { class: 'spread wrap mb' }, [
      U.el('div', {}, [
        U.el('h3', { text: '💳 Debt snowball' }),
        U.el('p', { class: 'fine muted', text: 'List every debt, log your payments, and knock them out smallest-first. You are building momentum — one payment at a time.' })
      ]),
      U.el('div', { class: 'row gap wrap' }, [
        methodSelect(host),
        U.el('button', { class: 'btn btn-primary btn-sm', html: '+ Add debt', onclick: () => D.debtModal(null, host) })
      ])
    ]));

    if (!d.debts.length) {
      host.appendChild(U.el('div', { class: 'card empty', html: 'No debts yet.<br>Add your first one — credit cards, loans, anything you owe — and let\'s start the snowball.' }));
      return;
    }

    host.appendChild(summaryCard(d, host));
    host.appendChild(planCard(d, host));

    const order = M.snowballOrder(d, D.state.method);
    const focus = M.debtFocus(d, D.state.method);
    const list = U.el('div', { class: 'debt-list mt' });
    order.forEach((debt, i) => list.appendChild(debtCard(d, debt, i + 1, focus && focus.id === debt.id, host)));
    host.appendChild(list);
  };

  function methodSelect(host) {
    const sel = U.el('select', { id: 'debt-method', style: 'max-width:280px' });
    M.DEBT_METHODS.forEach(m => sel.appendChild(U.el('option', { value: m.id, text: m.label })));
    sel.value = D.state.method;
    sel.addEventListener('change', () => { D.state.method = sel.value; D.render(host); });
    return U.el('label', { class: 'field', style: 'margin:0' }, [U.el('span', { text: 'Payoff strategy' }), sel]);
  }

  function summaryCard(d, host) {
    const t = M.debtTotals(d);
    const plan = M.debtPayoffPlan(d, D.state.extra, D.state.method);
    const pct = Math.round(t.progress * 100);
    const c = U.el('div', { class: 'card' });
    c.appendChild(U.el('div', { class: 'debt-summary' }, [
      stat('Total owed', U.fmtMoney(t.balance), t.balance > 0 ? 'danger' : 'good', t.active + ' active · ' + t.paidOff + ' paid off'),
      stat('Paid off so far', U.fmtMoney(t.paid), 'good', pct + '% of ' + U.fmtMoney(t.original)),
      stat('Debt-free estimate', plan.debtFreeDate ? U.fmtDate(plan.debtFreeDate) : '—', '', (plan.months && isFinite(plan.months)) ? plan.months + ' months at ' + U.fmtMoney(plan.monthlyBudget) + '/mo' : 'add a minimum payment')
    ]));
    c.appendChild(U.el('div', { class: 'bar mt' }, [U.el('i', { style: 'width:' + U.clamp(pct, 0, 100) + '%' })]));
    const cheer = t.balance <= 0
      ? '🏆 Every debt is paid off — you are DEBT FREE! Take a moment to celebrate.'
      : pct >= 75 ? '🔥 You have cleared ' + pct + '% of your debt. The end is close!'
      : pct >= 50 ? '💪 More than halfway there — keep the momentum going!'
      : pct >= 25 ? '🌟 ' + pct + '% done and building. Consistency is winning.'
      : '🌱 Great start — ' + U.fmtMoney(t.paid) + ' paid off already. Keep rolling!';
    c.appendChild(U.el('p', { class: 'debt-cheer', text: cheer }));
    return c;
  }

  function stat(label, value, tone, sub) {
    return U.el('div', { class: 'stat' }, [
      U.el('div', { class: 'label', text: label }),
      U.el('div', { class: 'value ' + (tone || ''), text: value }),
      U.el('div', { class: 'sub', text: sub || '' })
    ]);
  }

  function planCard(d, host) {
    const c = U.el('div', { class: 'card mt' });
    const focus = M.debtFocus(d, D.state.method);
    c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { text: '🎯 Your payoff plan' })]));

    const extraInput = U.el('input', { id: 'debt-extra', type: 'number', step: '0.01', min: '0', value: D.state.extra || '', style: 'max-width:160px', placeholder: '0.00' });
    extraInput.addEventListener('change', () => { D.state.extra = Math.max(0, U.num(extraInput.value)); D.render(host); });
    c.appendChild(U.el('label', { class: 'field', style: 'margin-bottom:6px' }, [U.el('span', { text: 'Extra you can throw at debt each month' }), extraInput]));

    if (focus) {
      c.appendChild(U.el('div', { class: 'debt-focus' }, [
        U.el('div', { class: 'fine muted', text: 'Attack this one first' }),
        U.el('div', { style: 'font-weight:700;font-size:15px', text: focus.name }),
        U.el('div', { class: 'fine muted', text: U.fmtMoney(M.debtBalance(focus)) + ' left' + (U.num(focus.interestRate) ? ' · ' + U.num(focus.interestRate) + '% APR' : '') })
      ]));
    }

    const plan = M.debtPayoffPlan(d, D.state.extra, D.state.method);
    if (plan.order && plan.order.length) {
      const wrap = U.el('div', { class: 'table-wrap debt-plan-table' });
      const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, ['Order', 'Debt', 'Paid off', 'Est. interest'].map(h => U.el('th', { text: h })))));
      const tb = U.el('tbody', {});
      let prevInterest = 0;
      plan.order.forEach((o, i) => {
        const months = Math.max(1, o.month);
        const dt = new Date();
        const when = U.toISO(new Date(dt.getFullYear(), dt.getMonth() + months, dt.getDate()));
        const interest = U.round2(o.interest - prevInterest);
        prevInterest = o.interest;
        tb.appendChild(U.el('tr', {}, [
          U.el('td', { text: '#' + (i + 1) }),
          U.el('td', { text: o.name }),
          U.el('td', { text: U.fmtDate(when) + ' (' + months + ' mo)' }),
          U.el('td', { class: 'mono', text: U.fmtMoney(interest) })
        ]));
      });
      tbl.appendChild(tb); wrap.appendChild(tbl); c.appendChild(wrap);
      c.appendChild(U.el('p', { class: 'fine muted mt', text: 'Estimated total interest: ' + U.fmtMoney(plan.totalInterest) + '. Add an extra monthly amount above to finish faster and pay less interest.' }));
    } else {
      c.appendChild(U.el('div', { class: 'empty', text: 'Add minimum payments to your debts to see the payoff order.' }));
    }
    return c;
  }

  function debtCard(d, debt, rank, isFocus, host) {
    const bal = M.debtBalance(debt);
    const paid = M.debtPaidDown(debt);
    const pct = Math.round(M.debtProgress(debt) * 100);
    const off = M.debtIsPaidOff(debt);
    const isOpen = !!D.state.expanded[debt.id];

    const linked = M.debtTransactions(d, debt);
    const chevron = U.el('span', { class: 'debt-chevron', text: isOpen ? '▾' : '▸' });
    const head = U.el('button', { class: 'debt-head', type: 'button' }, [
      chevron,
      U.el('span', { class: 'debt-rank', text: off ? '✓' : String(rank) }),
      U.el('div', { class: 'grow', style: 'min-width:0' }, [
        U.el('div', { class: 'row gap wrap' }, [
          U.el('span', { style: 'font-weight:650', text: debt.name || 'Debt' }),
          U.el('span', { class: 'chip', text: M.debtType(debt.type).label }),
          off ? U.el('span', { class: 'chip income', text: 'paid off' }) : null,
          isFocus && !off ? U.el('span', { class: 'chip expense', text: 'focus' }) : null
        ]),
        U.el('div', { class: 'fine muted', text: (debt.payments || []).length + ' payment' + ((debt.payments || []).length === 1 ? '' : 's') + ' · ' + U.fmtMoney(paid) + ' paid' + (linked.length ? ' · ' + linked.length + ' linked' : '') })
      ]),
      U.el('div', { class: 'debt-bal', style: 'text-align:right' }, [
        U.el('div', { class: 'mono ' + (off ? 'good' : 'danger'), text: U.fmtMoney(bal) }),
        U.el('div', { class: 'fine muted', text: pct + '%' })
      ])
    ]);

    const panel = U.el('div', { class: 'debt-panel' + (isOpen ? '' : ' hidden') });
    panel.appendChild(linkedSection(d, debt, host));
    panel.appendChild(paymentsSection(d, debt, host));
    panel.appendChild(U.el('div', { class: 'row gap wrap mt' }, [
      U.el('button', { class: 'btn btn-sm btn-primary', html: '💵 Record payment', onclick: () => D.paymentModal(debt, host) }),
      U.el('button', { class: 'btn btn-sm', html: '✏ Edit', onclick: () => D.debtModal(debt, host) }),
      U.el('button', { class: 'btn btn-sm btn-ghost', html: '🗑 Delete', onclick: async () => {
        if (await U.confirm('Delete "' + (debt.name || 'this debt') + '" and its payment history?', { danger: true })) {
          d.debts = d.debts.filter(x => x.id !== debt.id);
          releaseDebtCategory(d, debt);
          delete D.state.expanded[debt.id];
          MV.store.emit();
        }
      } })
    ]));

    head.addEventListener('click', () => {
      const open = panel.classList.toggle('hidden');
      D.state.expanded[debt.id] = !open;
      chevron.textContent = !open ? '▾' : '▸';
    });

    const card = U.el('div', { class: 'card pad-sm debt-card' + (isFocus && !off ? ' is-focus' : '') + (off ? ' is-paid' : '') }, [
      head,
      U.el('div', { class: 'bar mt' }, [U.el('i', { class: off ? '' : '', style: 'width:' + U.clamp(pct, 0, 100) + '%' })]),
      U.el('p', { class: 'debt-cheer fine', text: M.debtEncouragement(debt) }),
      panel
    ]);
    return card;
  }

  function linkedSection(d, debt, host) {
    const cat = M.debtCategory(d, debt);
    const txs = M.debtTransactions(d, debt);
    const wrap = U.el('div', { class: 'debt-payments' });
    wrap.appendChild(U.el('div', { class: 'spread' }, [
      U.el('b', { class: 'fine', text: 'Linked transactions' }),
      U.el('span', { class: 'fine muted', text: cat ? 'Category: ' + M.categoryFullName(d, cat.id) : 'No category' })
    ]));
    wrap.appendChild(U.el('p', { class: 'fine muted', style: 'margin:4px 0 8px', text: 'Assign any ledger transaction to this debt by choosing its category. Linked transactions are tagged here; log a payment to update the balance.' }));

    if (txs.length) {
      const tbl = U.el('table', { class: 'debt-pay-table' });
      const tb = U.el('tbody', {});
      txs.forEach(tx => {
        const amt = M.debtTransactionAmount(d, debt, tx);
        tb.appendChild(U.el('tr', {}, [
          U.el('td', { text: U.fmtDate(tx.date) }),
          U.el('td', { text: tx.payeeName || tx.memo || '—' }),
          U.el('td', { class: 'mono ' + (amt < 0 ? 'neg' : 'pos'), text: amt.toFixed(2) }),
          U.el('td', { style: 'width:34px' }, U.el('button', { class: 'icon-btn', html: '✏', title: 'Edit transaction', onclick: () => MV.ledger.txModal(tx) }))
        ]));
      });
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
    } else {
      wrap.appendChild(U.el('div', { class: 'debt-empty fine muted', text: 'No transactions linked yet.' }));
    }

    if (cat && d.accounts.length) {
      wrap.appendChild(U.el('div', { class: 'row gap wrap mt' }, [
        U.el('button', { class: 'btn btn-sm', html: '＋ Assign a transaction', onclick: () => MV.ledger.txModal({ accountId: d.accounts[0].id, categoryId: cat.id }) })
      ]));
    }
    return wrap;
  }

  // Remove the auto-managed category when a debt is deleted. Categories that
  // still have transactions are detached instead so history stays readable.
  function releaseDebtCategory(d, debt) {
    const cat = M.debtCategory(d, debt);
    if (!cat) return;
    const used = d.transactions.some(tx => tx.categoryId === cat.id || (tx.splits || []).some(r => r.categoryId === cat.id));
    if (used) {
      cat.debtId = null;
      cat.temporary = false;
    } else {
      d.categories = d.categories.filter(c => c.id !== cat.id);
    }
  }

  function paymentsSection(d, debt, host) {
    const wrap = U.el('div', { class: 'debt-payments' });
    wrap.appendChild(U.el('div', { class: 'spread' }, [
      U.el('b', { class: 'fine', text: 'Payment history' }),
      U.el('span', { class: 'fine muted', text: (debt.payments || []).length + ' logged' })
    ]));
    const payments = (debt.payments || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    if (!payments.length) {
      wrap.appendChild(U.el('div', { class: 'debt-empty fine muted', text: 'No payments logged yet. Record one to watch this bar fill up! 🌱' }));
      return wrap;
    }
    const tbl = U.el('table', { class: 'debt-pay-table' });
    const tb = U.el('tbody', {});
    payments.forEach(p => {
      tb.appendChild(U.el('tr', {}, [
        U.el('td', { text: U.fmtDate(p.date) }),
        U.el('td', { class: 'mono pos', text: U.fmtMoney(Math.abs(U.num(p.amount))) }),
        U.el('td', { class: 'fine muted', text: p.note || (p.txId ? 'recorded in ledger' : '') }),
        U.el('td', { style: 'width:34px' }, U.el('button', { class: 'icon-btn', html: '🗑', title: 'Delete payment', onclick: async () => {
          if (!await U.confirm('Delete this payment? The debt balance will go back up.')) return;
          debt.payments = (debt.payments || []).filter(x => x.id !== p.id);
          if (p.txId) d.transactions = d.transactions.filter(t => !(t.id === p.txId || t.transferId === p.txId || (t.transferId && t.transferId === p.txId)));
          debt.balance = U.round2(M.debtBalance(debt) + Math.abs(U.num(p.amount)));
          MV.store.emit();
        } }))
      ]));
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    return wrap;
  }

  /* ---------------- modals ---------------- */
  D.debtModal = function (existing, host) {
    const d = MV.store.data;
    const isNew = !existing;
    const debt = existing || {
      id: U.uid('debt'), name: '', type: 'credit', balance: 0, originalBalance: 0,
      interestRate: 0, minimumPayment: 0, dueDay: '', accountId: '', notes: '',
      payments: [], createdAt: new Date().toISOString()
    };
    const f = U.el('div', {});
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Debt name' }), U.el('input', { id: 'debt-name', value: debt.name || '', placeholder: 'e.g. Visa Card, Car Loan' })]));

    const r1 = U.el('div', { class: 'field-row' });
    const typeSel = U.el('select', { id: 'debt-type' });
    M.DEBT_TYPES.forEach(t => typeSel.appendChild(U.el('option', { value: t.id, text: t.label })));
    typeSel.value = debt.type || 'credit';
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Type' }), typeSel]));
    const balInput = U.el('input', { id: 'debt-balance', type: 'number', step: '0.01', min: '0', value: debt.balance != null ? debt.balance : '' });
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Current balance owed' }), balInput]));
    f.appendChild(r1);

    const r2 = U.el('div', { class: 'field-row' });
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Original balance (for progress)' }), U.el('input', { id: 'debt-original', type: 'number', step: '0.01', min: '0', value: debt.originalBalance || '', placeholder: 'optional' })]));
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Interest rate % APR' }), U.el('input', { id: 'debt-rate', type: 'number', step: '0.01', min: '0', value: debt.interestRate || '' })]));
    f.appendChild(r2);

    const r3 = U.el('div', { class: 'field-row' });
    r3.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Minimum payment' }), U.el('input', { id: 'debt-min', type: 'number', step: '0.01', min: '0', value: debt.minimumPayment || '' })]));
    r3.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Due day of month' }), U.el('input', { id: 'debt-due', type: 'number', min: '1', max: '31', value: debt.dueDay || '', placeholder: 'e.g. 15' })]));
    f.appendChild(r3);

    if (d.accounts.length) {
      const acctSel = U.el('select', { id: 'debt-account' });
      acctSel.appendChild(U.el('option', { value: '', text: '— Not linked —' }));
      d.accounts.forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name + ' · ' + M.accountType(a.type).label })));
      acctSel.value = debt.accountId || '';
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Linked account (optional)' }), acctSel]));
    }
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Notes' }), U.el('textarea', { id: 'debt-notes', value: debt.notes || '' })]));

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: isNew ? 'Add a debt' : 'Edit debt', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: isNew ? 'Add debt' : 'Save changes', onclick: () => {
      const name = f.querySelector('#debt-name').value.trim();
      if (!name) { U.toast('Give this debt a name', 'bad'); return; }
      const balance = Math.max(0, U.num(f.querySelector('#debt-balance').value));
      const original = Math.max(0, U.num(f.querySelector('#debt-original').value)) || balance;
      debt.name = name;
      debt.type = f.querySelector('#debt-type').value;
      debt.balance = U.round2(balance);
      debt.originalBalance = U.round2(original);
      debt.interestRate = Math.max(0, U.num(f.querySelector('#debt-rate').value));
      debt.minimumPayment = Math.max(0, U.num(f.querySelector('#debt-min').value));
      debt.dueDay = f.querySelector('#debt-due').value;
      const acct = f.querySelector('#debt-account');
      debt.accountId = acct ? (acct.value || null) : null;
      debt.notes = f.querySelector('#debt-notes').value.trim();
      if (isNew) {
        debt.payments = [];
        debt.createdAt = new Date().toISOString();
        d.debts.push(debt);
      }
      M.ensureDebtCategory(d, debt);
      MV.store.emit();
      api.close();
      if (host) D.render(host);
    } }));
  };

  D.paymentModal = function (debt, host) {
    const d = MV.store.data;
    const f = U.el('div', {});
    f.appendChild(U.el('p', { class: 'soft', style: 'margin:0 0 10px', text: 'Log a payment toward "' + (debt.name || 'this debt') + '". Nice work — every payment is progress! 💪' }));
    const r1 = U.el('div', { class: 'field-row' });
    const amtInput = U.el('input', { id: 'pay-amount', type: 'number', step: '0.01', min: '0', value: debt.minimumPayment ? debt.minimumPayment : '' });
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Payment amount' }), amtInput]));
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Date' }), U.el('input', { id: 'pay-date', type: 'date', value: U.todayISO() })]));
    f.appendChild(r1);
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Note (optional)' }), U.el('input', { id: 'pay-note', placeholder: 'e.g. extra payment' })]));

    let fromSel = null, ledgerChk = null;
    if (d.accounts.length) {
      fromSel = U.el('select', { id: 'pay-from' });
      fromSel.appendChild(U.el('option', { value: '', text: '— Do not record in ledger —' }));
      d.accounts.forEach(a => fromSel.appendChild(U.el('option', { value: a.id, text: a.name })));
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Pay from account (optional)' }), fromSel]));
      ledgerChk = U.el('input', { type: 'checkbox', id: 'pay-ledger', checked: !!debt.accountId });
      f.appendChild(U.el('label', { class: 'check' }, [ledgerChk, U.el('span', { text: 'Also create a transaction in my ledger' })]));
    }

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: 'Record a payment', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', html: '✓ Log payment', onclick: () => {
      const amt = Math.abs(U.num(amtInput.value));
      if (!amt) { U.toast('Enter a payment amount', 'bad'); return; }
      const date = f.querySelector('#pay-date').value || U.todayISO();
      const note = f.querySelector('#pay-note').value.trim();
      const payment = { id: U.uid('pay'), date: date, amount: U.round2(amt), note: note };
      if (!Array.isArray(debt.payments)) debt.payments = [];
      debt.payments.push(payment);
      debt.balance = U.round2(Math.max(0, M.debtBalance(debt) - amt));

      const fromId = fromSel ? fromSel.value : '';
      if (fromId && ledgerChk && ledgerChk.checked) {
        const txId = recordLedgerPayment(d, debt, payment, fromId);
        if (txId) payment.txId = txId;
      }
      MV.store.emit();
      api.close();
      const paidOff = M.debtIsPaidOff(debt);
      U.toast(paidOff ? '🎉 ' + (debt.name || 'Debt') + ' is PAID OFF! Incredible work!' : '💪 Payment logged — ' + U.fmtMoney(M.debtBalance(debt)) + ' to go!', 'good', 4500);
      if (host) D.render(host);
    } }));
  };

  // Create a matching ledger transaction (a transfer when the debt is linked to a
  // liability account, otherwise an expense). Returns the new transaction id.
  function recordLedgerPayment(d, debt, payment, fromAccountId) {
    const cat = (M.ensureDebtCategory(d, debt) || {}).id || null;
    const name = debt.name || 'Debt payment';
    const linked = debt.accountId && M.account(d, debt.accountId) ? debt.accountId : null;
    if (linked && linked !== fromAccountId) {
      const outId = U.uid('tx'), inId = U.uid('tx');
      d.transactions.push({
        id: outId, accountId: fromAccountId, date: payment.date, payeeName: name,
        memo: payment.note || '', amount: U.round2(-payment.amount), categoryId: null,
        transferAccountId: linked, splits: [], cleared: 'uncleared', transferId: inId,
        receiptId: null, createdAt: new Date().toISOString()
      });
      d.transactions.push({
        id: inId, accountId: linked, date: payment.date, payeeName: name,
        memo: payment.note || '', amount: U.round2(payment.amount), categoryId: null,
        transferAccountId: fromAccountId, splits: [], cleared: 'uncleared', transferId: outId,
        receiptId: null, createdAt: new Date().toISOString()
      });
      return outId;
    }
    const id = U.uid('tx');
    d.transactions.push({
      id: id, accountId: fromAccountId, date: payment.date, payeeName: name,
      memo: payment.note || '', amount: U.round2(-payment.amount), categoryId: cat,
      transferAccountId: null, splits: [], cleared: 'uncleared', receiptId: null,
      createdAt: new Date().toISOString()
    });
    return id;
  }

})(window);
