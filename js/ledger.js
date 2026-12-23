/* ============================================================
   ledger.js — accounts grid, register/ledger, transaction editor,
   reconciliation
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const L = MV.ledger = {};

  /* ================== ACCOUNTS GRID ================== */
  L.renderAccounts = function (host) {
    const data = MV.store.data;
    host.replaceChildren();
    const head = U.el('div', { class: 'section-title' }, [
      U.el('h3', { text: 'Accounts & balances' }),
      U.el('button', { class: 'btn btn-sm btn-primary', html: '+ Add account', onclick: () => L.accountModal() })
    ]);
    host.appendChild(head);

    const grid = U.el('div', { class: 'grid cols-2' });
    const open = data.accounts.filter(a => !a.closed);
    const closed = data.accounts.filter(a => a.closed);
    open.forEach(a => grid.appendChild(accountCard(a)));
    if (!open.length) grid.appendChild(U.el('div', { class: 'card empty', html: '<div>No accounts yet.<br><b>Add your first account</b> to start tracking.</div>' }));

    // summary cards
    const nw = M.netWorth(data);
    const summary = U.el('div', { class: 'grid cols-3 mb mt' }, [
      statCard('Net worth', U.fmtMoney(nw.net), nw.net >= 0 ? 'good' : 'bad', 'Assets minus liabilities'),
      statCard('Assets', U.fmtMoney(nw.assets), 'good', 'Total in asset accounts'),
      statCard('Liabilities', U.fmtMoney(nw.liabilities), 'bad', 'Total owed')
    ]);
    host.appendChild(summary);
    host.appendChild(grid);

    if (closed.length) {
      host.appendChild(U.el('div', { class: 'section-title' }, [U.el('h3', { class: 'muted', text: 'Closed accounts' })]));
      closed.forEach(a => host.appendChild(U.el('div', { class: 'card pad-sm row gap mb', style: 'opacity:.65' }, [
        U.el('div', { class: 'grow', html: '<b>' + U.escapeHtml(a.name) + '</b> <span class="muted">— ' + U.escapeHtml(a.bankName || '') + '</span>' }),
        U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Reopen', onclick: () => { a.closed = false; MV.store.emit(); } })
      ])));
    }

    function accountCard(a) {
      const bal = M.accountBalance(data, a.id);
      const cleared = M.accountClearedBalance(data, a.id);
      const t = M.accountType(a.type);
      const count = M.transactionsForAccount(data, a.id).length;
      return U.el('div', { class: 'card acct-card', onclick: () => MV.app.nav('ledger', a.id) }, [
        U.el('div', { class: 'spread' }, [
          U.el('span', { class: 'acct-type', text: t.label }),
          U.el('span', { class: 'chip', text: MV.store.data.meta.name === 'demo' ? '' : (a.bankName || '') || ' ' })
        ]),
        U.el('div', { class: 'bal ' + (bal < 0 ? 'danger' : ''), text: U.fmtMoney(bal) }),
        U.el('div', { class: 'row spread fine muted' }, [
          U.el('span', { text: a.name }),
          U.el('span', { text: count + ' txns • cleared ' + U.fmtMoney(cleared) })
        ])
      ]);
    }
    function statCard(label, value, tone, sub) {
      return U.el('div', { class: 'card stat' }, [
        U.el('div', { class: 'label', text: label }),
        U.el('div', { class: 'value ' + (tone || ''), text: value }),
        U.el('div', { class: 'sub', text: sub })
      ]);
    }
    host.appendChild(U.el('p', { class: 'fine muted mt', text: 'Tip: click any account to open its ledger, import a CSV, and reconcile.' }));
  };

  /* ================== ACCOUNT MODAL ================== */
  L.accountModal = function (existing) {
    const a = existing || {
      id: U.uid('acct'), name: '', type: 'checking', bankName: '', accountNumber: '',
      routingNumber: '', holderName: '', openingBalance: 0, openingDate: U.todayISO(),
      notes: '', closed: false
    };
    const f = U.el('div', {});
    const typeSel = U.el('select', { id: 'type' });
    M.ACCOUNT_TYPES.forEach(t => { const o = U.el('option', { value: t.id, text: t.label }); if (t.id === a.type) o.selected = true; typeSel.appendChild(o); });
    f.appendChild(fieldRowCustom('name', 'Account name *', a.name, 'type', 'Type', typeSel));
    f.appendChild(fieldRow('bankName', 'Bank / institution', a.bankName, 'accountNumber', 'Account number', a.accountNumber));
    f.appendChild(fieldRow('holderName', 'Account holder', a.holderName, 'routingNumber', 'Routing / sort / IBAN', a.routingNumber));
    f.appendChild(fieldRow('openingBalance', 'Starting balance', a.openingBalance, 'openingDate', 'Starting date', a.openingDate));
    f.appendChild(labelField('notes', 'Notes', a.notes, true));
    const save = (api) => {
      const v = readVals(f);
      if (!v.name) { U.toast('Account name is required', 'bad'); return; }
      a.name = v.name; a.type = v.type; a.bankName = v.bankName || ''; a.accountNumber = v.accountNumber || '';
      a.holderName = v.holderName || ''; a.routingNumber = v.routingNumber || '';
      a.openingDate = v.openingDate || U.todayISO(); a.notes = v.notes || '';
      const prevOpen = a.openingBalance;
      a.openingBalance = U.num(v.openingBalance);
      if (!existing && MV.store.data.accounts.indexOf(a) < 0) MV.store.data.accounts.push(a);
      MV.store.emit();
      U.toast('Account saved', 'good');
      api.close();
    };
    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    foot.appendChild(U.el('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: () => api.close() }));
    if (existing) foot.appendChild(U.el('button', { class: 'btn btn-danger', text: 'Delete', onclick: async () => { const ok = await U.confirm('Delete this account and all its transactions?', { danger: true }); if (ok) { MV.store.data.accounts = MV.store.data.accounts.filter(x => x.id !== a.id); MV.store.data.transactions = MV.store.data.transactions.filter(t => t.accountId !== a.id); MV.store.emit(); api.close(); } } }));
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Save', onclick: () => save(api) }));
    const api = U.modal({ title: existing ? 'Edit account' : 'Add account', body: f, footer: foot });
  };

  /* ================== LEDGER (REGISTER) ================== */
  L.currentAccountId = null;

  L.renderLedger = function (host, accountId, opts) {
    opts = opts || {};
    L.currentAccountId = accountId;
    const data = MV.store.data;
    const acct = M.account(data, accountId);
    host.replaceChildren();
    if (!acct) { host.appendChild(U.el('div', { class: 'card empty', text: 'Account not found.' })); return; }

    const bal = M.accountBalance(data, accountId);
    const cleared = M.accountClearedBalance(data, accountId);

    const info = U.el('div', { class: 'card mb' }, [
      U.el('div', { class: 'spread' }, [
        U.el('div', {}, [
          U.el('div', { class: 'acct-type', text: M.accountType(acct.type).label }),
          U.el('h2', { text: acct.name }),
          U.el('div', { class: 'fine muted', text: acct.bankName + (acct.accountNumber ? ' • …' + acct.accountNumber.slice(-4) : '') })
        ]),
        U.el('div', { class: 'right' }, [
          U.el('div', { class: 'stat' }, [
            U.el('span', { class: 'label', text: 'Balance' }),
            U.el('span', { class: 'value ' + (bal < 0 ? 'danger' : ''), text: U.fmtMoney(bal) })
          ]),
          U.el('div', { class: 'fine muted', text: 'Cleared: ' + U.fmtMoney(cleared) })
        ])
      ]),
      U.el('div', { class: 'row gap mt wrap' }, [
        U.el('button', { class: 'btn btn-primary btn-sm', html: '+ Transaction', onclick: () => L.txModal({ accountId: accountId }) }),
        U.el('button', { class: 'btn btn-sm', html: '⬆ Import CSV', onclick: () => MV.importexport.csvModal(accountId) }),
        U.el('button', { class: 'btn btn-sm', html: '⚖ Reconcile', onclick: () => L.reconcileModal(accountId) }),
        U.el('button', { class: 'btn btn-sm btn-ghost', html: '✏ Edit account', onclick: () => L.accountModal(acct) }),
        U.el('div', { class: 'grow' }),
        U.el('button', { class: 'btn btn-sm btn-ghost', text: opts.backLabel || '← All accounts', onclick: () => MV.app.nav('accounts') })
      ])
    ]);
    host.appendChild(info);

    const txs = M.transactionsForAccount(data, accountId);
    if (!txs.length) {
      host.appendChild(U.el('div', { class: 'card empty', html: 'No transactions yet.<br>Click <b>Import CSV</b> to pull in a bank statement, or add one manually.' }));
      return;
    }

    const wrap = U.el('div', { class: 'table-wrap' });
    const tbl = U.el('table', {});
    const thead = U.el('thead', {}, U.el('tr', {}, [
      th('Date', 'left'), th('Payee', 'left'), th('Category', 'left'), th('Memo', 'left'),
      th('Amount', 'amount'), th('Balance', 'amount'), th('Status', 'center'), th('', 'right')
    ]));
    tbl.appendChild(thead);
    const tbody = U.el('tbody', {});
    let running = U.num(acct.openingBalance);
    txs.forEach(tx => {
      const portion = M.txPortionAmount(data, tx, accountId);
      running = U.round2(running + portion);
      const isSplit = !!(tx.splits && tx.splits.length);
      const tr = U.el('tr', {}, [
        td(U.fmtDate(tx.date)),
        td(U.el('div', {}, [
          U.el('div', { style: 'font-weight:600', text: tx.payeeName || (tx.transferAccountId ? 'Transfer' : '(unknown)') }),
          U.el('div', { class: 'fine muted', text: (tx.memo || '') + (tx.receiptId ? ' 🧾' : '') })
        ])),
        td(U.el('span', { class: 'chip', text: tx.transferAccountId ? transferChip(data, tx) : (isSplit ? (M.txCategorySummary(data, tx, accountId) || 'Split') : categoryChip(data, tx)) })),
        td(U.el('span', { class: 'muted', text: (tx.memo || '') }), ''),
        td(U.el('span', { class: 'amount ' + (portion < 0 ? 'neg' : 'pos'), text: portion.toFixed(data.settings.decimalPlaces) })),
        td(U.el('span', { class: 'amount muted', text: running.toFixed(2) })),
        td(U.el('button', { class: 'status-pill st-' + tx.cleared, text: tx.cleared, onclick: () => cycleCleared(tx) })),
        td(U.el('div', { class: 'row gap', style: 'justify-content:flex-end' }, [
          U.el('button', { class: 'icon-btn', html: '🧾', title: 'Attach receipt', onclick: () => L.receiptAttach(tx) }),
          U.el('button', { class: 'icon-btn', html: '✏', title: 'Edit', onclick: () => L.txModal(tx) }),
          U.el('button', { class: 'icon-btn', html: '🗑', title: 'Delete', onclick: async () => { if (await U.confirm('Delete this transaction?', { danger: true })) { removeTx(data, tx); MV.store.emit(); } } })
        ]))
      ]);
      tbody.appendChild(tr);
    });
    // opening balance row
    const ob = U.el('tr', { style: 'background:var(--primary-soft)' }, [
      td(U.fmtDate(acct.openingDate) + ' • Opening'), td(U.el('b', { text: acct.name })), td(U.el('span', { class: 'chip', text: 'Starting balance' })),
      td(''), td(U.el('span', { class: 'amount pos', text: U.fmtMoney(acct.openingBalance) })),
      td(U.el('span', { class: 'amount', text: U.num(acct.openingBalance).toFixed(2) })), td(''), td('')
    ]);
    tbody.appendChild(ob);
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    host.appendChild(wrap);
    host.appendChild(U.el('p', { class: 'fine muted mt center', text: 'Click the status pill to mark a transaction cleared / reconciled.' }));

    function cycleCleared(tx) {
      const order = ['uncleared', 'cleared', 'reconciled'];
      tx.cleared = order[(order.indexOf(tx.cleared) + 1) % order.length];
      MV.store.emit();
    }
  };

  /* ================== TRANSACTION MODAL ================== */
  L.txModal = function (txOrCtx, onSave) {
    const data = MV.store.data;
    const existing = txOrCtx && txOrCtx.id && data.transactions.indexOf(txOrCtx) >= 0 ? txOrCtx : null;
    const ctx = existing ? {} : (txOrCtx || {});
    const t = existing ? U.deepClone(existing) : {
      id: U.uid('tx'), accountId: ctx.accountId || data.accounts[0] && data.accounts[0].id || '',
      date: ctx.date || U.todayISO(), payeeName: (ctx.payeeName || ''), payeeId: null,
      amount: ctx.amount != null ? ctx.amount : (ctx.receiptAmount || ''), memo: ctx.memo || '',
      categoryId: ctx.categoryId || '', transferAccountId: ctx.transferAccountId || null, goalId: ctx.goalId || null,
      billId: ctx.billId || null, billDate: ctx.billDate || null,
      splits: [], cleared: 'uncleared', receiptId: ctx.receiptId || null, createdAt: new Date().toISOString()
    };
    if (existing) t.receiptId = existing.receiptId;

    const f = U.el('div', {});
    const accountSel = accountSelect(t.accountId);
    const accountField = U.el('label', { class: 'field', style: 'margin-bottom:4px' }, [U.el('span', { text: 'Account' }), accountSel]);
    f.appendChild(accountField);
    const payeeName = uniquePayees().includes(t.payeeName) ? t.payeeName : (uniquePayees().find(p => p && p.toLowerCase() === (t.payeeName || '').toLowerCase()) || t.payeeName);
    const r1 = U.el('div', { class: 'field-row' });
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Date' }), U.el('input', { id: 'tx-date', type: 'date', value: t.date || U.todayISO() })]));
    r1.appendChild(fieldWithDatalist('tx-payee', 'Payee', payeeName));
    f.appendChild(r1);

    // amount + category + split + transfer
    const isTransfer = !existing && !ctx.transferAccountId ? false : !!t.transferAccountId;
    const selectedCat = t.categoryId ? M.category(data, t.categoryId) : null;
    const splitCats = (t.splits || []).map(s => M.category(data, s.categoryId)).filter(Boolean);
    let txType = 'expense';
    if (selectedCat) {
      txType = selectedCat.type;
    } else if (splitCats.length) {
      txType = splitCats[0].type;
    } else if (U.num(t.amount) > 0) {
      txType = 'income';
    }
    let mode = isTransfer ? 'transfer' : ((t.splits && t.splits.length) ? 'split' : 'category');
    const categorySel = categorySelect(t.categoryId, txType);
    const transferSel = transferSelect(t.transferAccountId);
    categorySel.id = 'tx-category';
    transferSel.id = 'tx-transfer';
    const modeTabs = U.el('div', { class: 'tabs', style: 'margin-bottom:10px' }, [
      U.el('button', { class: 'tab-b ' + (mode === 'category' ? 'active' : '') + ' cat', type: 'button', text: 'Category', onclick: (e) => setMode('category', e) }),
      U.el('button', { class: 'tab-b ' + (mode === 'split' ? 'active' : '') + ' spl', type: 'button', text: 'Split', onclick: (e) => setMode('split', e) }),
      U.el('button', { class: 'tab-b ' + (mode === 'transfer' ? 'active' : '') + ' tr', type: 'button', text: 'Transfer', onclick: (e) => setMode('transfer', e) })
    ]);
    const amountInput = U.el('input', { id: 'tx-amount', value: t.amount == null ? '' : t.amount });
    const typeTabs = U.el('div', { class: 'tabs', style: 'margin-bottom:10px' }, [
      U.el('button', { class: 'tab-t ' + (txType === 'income' ? 'active' : '') + ' inc', type: 'button', text: 'Income / Deposit', onclick: (e) => setType('income', e) }),
      U.el('button', { class: 'tab-t ' + (txType === 'expense' ? 'active' : '') + ' exp', type: 'button', text: 'Expense / Withdraw', onclick: (e) => setType('expense', e) })
    ]);
    const catWrap = U.el('div', { class: 'field' + (mode === 'category' ? '' : ' hidden'), style: 'margin-bottom:4px' }, [U.el('span', { text: 'Category' }), categorySel]);
    const trWrap = U.el('div', { class: 'field' + (mode === 'transfer' ? '' : ' hidden'), style: 'margin-bottom:4px' }, [U.el('span', { text: 'Transfer to account' }), transferSel]);
    const goalSel = U.el('select', { id: 'tx-goal' });
    const goalWrap = U.el('div', { class: 'field hidden', id: 'tx-goal-wrap', style: 'margin-bottom:4px' }, [
      U.el('span', { text: 'Assign to savings goal' }),
      goalSel,
      U.el('p', { class: 'fine muted', style: 'margin:4px 0 0', text: 'This amount is going into a savings account. Pick a goal to count it toward.' })
    ]);
    const splitWrap = U.el('div', { class: 'field' + (mode === 'split' ? '' : ' hidden'), style: 'margin-bottom:4px' }, [U.el('span', { text: 'Split across accounts and categories' })]);
    f.appendChild(typeTabs);
    f.appendChild(modeTabs);
    f.appendChild(catWrap); f.appendChild(trWrap); f.appendChild(goalWrap);
    if (mode !== 'transfer') {
      const v = U.num(amountInput.value);
      if (v !== 0) amountInput.value = txType === 'income' ? Math.abs(v) : -Math.abs(v);
    }
    // For new expense txs with empty amount, the input will auto-sign negative as you type (see input listener)

    amountInput.addEventListener('input', () => {
      if (mode === 'transfer') return;
      const v = U.num(amountInput.value);
      if (v !== 0) {
        const signed = txType === 'income' ? Math.abs(v) : -Math.abs(v);
        if (amountInput.value != signed) {
          amountInput.value = signed;
        }
      }
      splitEditor.setTotal(amountInput.value);
    });

    function setType(type, e) {
      e && e.preventDefault();
      txType = type;
      U.$$('.tab-t', typeTabs).forEach(b => b.classList.remove('active'));
      U.$(type === 'income' ? '.tab-t.inc' : '.tab-t.exp', typeTabs).classList.add('active');
      const v = U.num(amountInput.value);
      amountInput.value = v === 0 ? '' : (type === 'income' ? Math.abs(v) : -Math.abs(v));
      repopulateCategory(categorySel, categorySel.value, type);
      splitEditor.setType(type);
      refreshGoalField();
    }

    function savingsTargetId() {
      if (mode === 'transfer') {
        const id = transferSel.value;
        return M.isSavingsAccount(data, id) ? id : null;
      }
      if (mode === 'split') return null;
      const id = accountSel.value;
      if (M.isSavingsAccount(data, id) && txType === 'income') return id;
      return null;
    }

    function refreshGoalField() {
      const target = savingsTargetId();
      goalWrap.classList.toggle('hidden', !target);
      if (!target) return;
      const keep = goalSel.value || t.goalId || '';
      goalSel.replaceChildren();
      const goals = M.goalsForSavingsAccount(data, target);
      goalSel.appendChild(U.el('option', { value: '', text: goals.length ? "— Don't assign to a goal —" : '— No savings goals yet —' }));
      goals.forEach(g => {
        const linked = g.accountId ? M.account(data, g.accountId) : null;
        let label = g.name || 'Goal';
        if (linked) label += ' · ' + linked.name;
        const targetAmt = U.num(g.target);
        if (targetAmt) label += ' (' + U.fmtMoney(M.goalSaved(data, g)) + ' / ' + U.fmtMoney(targetAmt) + ')';
        goalSel.appendChild(U.el('option', { value: g.id, text: label }));
      });
      if (keep && Array.from(goalSel.options).some(o => o.value === keep)) goalSel.value = keep;
    }
    transferSel.addEventListener('change', refreshGoalField);
    accountSel.addEventListener('change', refreshGoalField);

    const r2 = U.el('div', { class: 'field-row' });
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Amount' }), amountInput]));
    const cl = fieldSelect('tx-cleared', 'Status', [['uncleared', 'Uncleared'], ['cleared', 'Cleared'], ['reconciled', 'Reconciled']], t.cleared);
    cl.classList.add('hidden');
    r2.appendChild(cl);
    f.appendChild(r2);
    const splitEditor = MV.splits.editor({ data: data, type: txType, total: U.num(amountInput.value), rows: t.splits || [], accountId: accountSel.value || t.accountId });
    splitWrap.appendChild(splitEditor.el);
    f.appendChild(splitWrap);
    f.appendChild(field('tx-memo', 'Memo / note', t.memo));

    // receipt
    const recInput = U.el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    const receiptRow = U.el('div', { class: 'row gap' }, [
      U.el('button', { type: 'button', class: 'btn btn-sm', id: 'attach-receipt', text: '🧾 ' + (t.receiptId ? 'Replace receipt' : 'Attach receipt'), onclick: () => recInput.click() }),
      recInput,
      U.el('span', { id: 'receipt-name', class: 'fine muted' })
    ]);
    f.appendChild(receiptRow);
    recInput.addEventListener('change', () => { if (recInput.files && recInput.files[0]) attachReceipt(recInput.files[0], t); });

    function setMode(m, e) {
      e && e.preventDefault();
      mode = m;
      catWrap.classList.toggle('hidden', m !== 'category');
      trWrap.classList.toggle('hidden', m !== 'transfer');
      splitWrap.classList.toggle('hidden', m !== 'split');
      accountField.classList.toggle('hidden', m === 'split');
      U.$$('.tab-b', modeTabs).forEach(b => b.classList.remove('active'));
      (m === 'transfer' ? U.$('.tab-b.tr', modeTabs) : m === 'split' ? U.$('.tab-b.spl', modeTabs) : U.$('.tab-b.cat', modeTabs)).classList.add('active');
      refreshGoalField();
      if (m === 'split') {
        splitEditor.setTotal(amountInput.value);
        splitEditor.setDefaultAccount(accountSel.value || t.accountId);
        if (!splitEditor.count()) splitEditor.addRow({ amount: splitEditor.remaining(), accountId: accountSel.value || t.accountId });
      }
    }

    async function attachReceipt(file, tt) {
      U.busy(true, 'Scanning receipt…');
      try {
        if (file.type.includes('image')) {
          const dataUrl = await U.readFileDataURL(file);
          const rec = { id: U.uid('rec'), name: file.name, mime: file.type, data: dataUrl, ocrText: '', merchant: '', amount: null, date: null, createdAt: new Date().toISOString() };
          MV.store.data.receipts.push(rec);
          if (existing) tt.receiptId = rec.id;
          U.$('#receipt-name', f).textContent = file.name + ' (stored encrypted)';
          const scanned = await MV.receipts.scan(file, p => U.busy(true, 'Parsing receipt ' + Math.round(p * 100) + '%…'));
          rec.ocrText = scanned.ocrText; rec.merchant = scanned.merchant;
          rec.amount = scanned.amount; rec.date = scanned.date;
          if (!existing) { tt.receiptId = rec.id; }
          if (scanned.merchant && !U.$('#tx-payee', f).value) U.$('#tx-payee', f).value = scanned.merchant;
          if (scanned.amount && !U.$('#tx-amount', f).value) U.$('#tx-amount', f).value = (scanned.amount > 0 ? -scanned.amount : 0);
          if (scanned.date && !U.$('#tx-date', f).value) U.$('#tx-date', f).value = scanned.date;
          U.toast('Receipt scanned' + (scanned.merchant ? ': ' + scanned.merchant : ''), 'good');
        } else {
          const data = await U.readFileDataURL(file);
          const rec = { id: U.uid('rec'), name: file.name, mime: file.type, data: data, ocrText: '', merchant: '', amount: null, date: null, createdAt: new Date().toISOString() };
          MV.store.data.receipts.push(rec);
          tt.receiptId = rec.id;
          U.$('#receipt-name', f).textContent = file.name + ' (stored encrypted)';
          U.toast('Document attached', 'good');
        }
      } catch (e) {
        console.error(e);
        U.toast('Receipt handling failed: ' + e.message, 'bad', 4000);
      } finally { U.busy(false); }
    }

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: existing ? 'Save changes' : 'Add transaction', onclick: () => save() }));
    refreshGoalField();
    const api = U.modal({ title: existing ? 'Edit transaction' : 'Add transaction', body: f, footer: foot, wide: false });

    function save() {
      const dt = U.parseDate(U.$('#tx-date', f).value);
      if (!dt) { U.toast('Enter a valid date', 'bad'); return; }
      let amount = U.num(U.$('#tx-amount', f).value);
      const payee = (U.$('#tx-payee', f).value || '').trim();
      const memo = (U.$('#tx-memo', f).value || '').trim();
      let accountId = accountSel.value || t.accountId;
      const isTr = mode === 'transfer';
      const isSplit = mode === 'split';
      const transferId = isTr ? (U.$('#tx-transfer', f) || U.$('select', trWrap)).value : null;
      let categoryId = isTr ? null : (U.$('#tx-category', f) || U.$('select', catWrap)).value;
      const goalTarget = savingsTargetId();
      const goalId = goalTarget ? ((U.$('#tx-goal', f) || {}).value || null) : null;
      let splits = [];

      if (isSplit) {
        categoryId = null;
        const rows = splitEditor.getRows();
        if (!rows.length) { U.toast('Add at least one split amount', 'bad'); return; }
        if (rows.some(r => !r.accountId)) { U.toast('Choose an account for every split', 'bad'); return; }
        const oneAccount = rows.every(r => r.accountId === rows[0].accountId);
        if (oneAccount && rows.some(r => !r.categoryId)) { U.toast('Choose a category for every split', 'bad'); return; }
        const sum = U.round2(rows.reduce((s, r) => s + r.amount, 0));
        if (amount === 0) {
          amount = sum;
        } else if (Math.abs(Math.abs(amount) - sum) > 0.005) {
          U.toast('Splits must add up to ' + U.fmtMoney(Math.abs(amount)) + ' — missing ' + U.fmtMoney(Math.abs(amount) - sum), 'bad', 4500);
          return;
        }
        splits = rows.map(r => ({ accountId: r.accountId, categoryId: r.categoryId || null, amount: U.round2(txType === 'income' ? r.amount : -r.amount), memo: r.memo }));
        accountId = rows[0].accountId;
      }

      if (!isTr && amount !== 0) amount = txType === 'income' ? Math.abs(amount) : -Math.abs(amount);
      if (amount === 0 && !existing) { U.toast('Enter a non-zero amount', 'bad'); return; }

      // ensure payee exists in payees list (soft ref)
      if (payee && !uniquePayees().includes(payee)) data.payees.push({ id: U.uid('pay'), name: payee, defaultCategoryId: categoryId, notes: '' });

      const newTx = {
        id: existing ? existing.id : U.uid('tx'),
        accountId: accountId, date: U.toISO(dt), payeeName: payee,
        payeeId: null, memo: memo, amount: U.round2(amount),
        categoryId: categoryId, transferAccountId: transferId, goalId: goalId,
        billId: existing ? existing.billId : (ctx.billId || null),
        billDate: existing ? existing.billDate : (ctx.billDate || null),
        splits: splits, cleared: existing ? existing.cleared : 'uncleared',
        receiptId: t.receiptId || null, createdAt: existing ? existing.createdAt : new Date().toISOString()
      };
      if (existing) { Object.assign(existing, newTx); }
      else data.transactions.push(newTx);

      // transfer counterpart
      if (transferId && transferId !== accountId) {
        const srcAcct = M.account(data, accountId), dstAcct = M.account(data, transferId);
        if (existing) {
          // remove old counterparts when switching
          data.transactions = data.transactions.filter(x => !(x.transferId === existing.transferId && x.id !== existing.id));
        }
        const pair = {
          id: U.uid('tx'), accountId: transferId, date: U.toISO(dt), payeeName: payee || ('Transfer to ' + (srcAcct ? srcAcct.name : '')),
          memo: memo, amount: U.round2(Math.abs(amount)), transferAccountId: accountId,
          categoryId: null, splits: [], cleared: existing ? existing.cleared : 'uncleared',
          goalId: goalId, transferId: newTx.id, createdAt: new Date().toISOString(), fromLedger: true
        };
        newTx.transferId = pair.id;
        newTx.amount = U.round2(-Math.abs(amount)); // money out of this account
        data.transactions.push(pair);
        if (existing) { /* keep both in sync */ }
      } else if (existing && existing.transferId) {
        // became a normal tx; drop counterpart
        data.transactions = data.transactions.filter(x => !(x.transferId === existing.transferId && x.id !== existing.id));
        newTx.transferId = null;
      }
      MV.store.emit();
      api.close();
      if (typeof onSave === 'function') onSave();
    }
  };

  /* ================== RECONCILIATION ================== */
  L.reconcileModal = function (accountId) {
    const data = MV.store.data;
    const acct = M.account(data, accountId);
    const txs = data.transactions.filter(t => M.txPortionAccountIds(data, t).indexOf(accountId) >= 0 && t.cleared !== 'reconciled');
    const body = U.el('div', {});
    body.appendChild(U.el('p', { class: 'soft', text: 'Enter the balance from your bank statement to find out if everything is accounted for. This is the last transaction date on your statement.' }));
    const r1 = U.el('div', { class: 'field-row' });
    r1.appendChild(field('rec-start', 'Starting balance (statement)', acct.reconciledStartingBalance != null ? acct.reconciledStartingBalance : 0));
    r1.appendChild(field('rec-end', 'Ending balance (statement)', ''));
    body.appendChild(r1);
    body.appendChild(U.el('p', { class: 'fine muted', text: "Below are your uncleared/reconciled toggles. Mark items that are ON your statement as 'cleared' by ticking them." }));

    const list = U.el('div', {});
    const state = {};
    txs.forEach(tx => state[tx.id] = tx.cleared !== 'reconciled');
    const renderRows = () => {
      list.replaceChildren();
      let sum = 0;
      txs.forEach(tx => {
        const val = M.txPortionAmount(data, tx, accountId);
        sum += state[tx.id] ? val : 0;
        list.appendChild(U.el('div', { class: 'row gap', style: 'padding:7px 0;border-bottom:1px dashed var(--border)' }, [
          U.el('input', { type: 'checkbox', checked: state[tx.id], style: 'width:auto', onclick: (e) => { state[tx.id] = e.target.checked; renderRows(); } }),
          U.el('span', { class: 'muted', text: U.fmtDate(tx.date) }),
          U.el('span', { class: 'grow nowrap', style: 'overflow:hidden;text-overflow:ellipsis', text: tx.payeeName || 'Transfer' }),
          U.el('span', { class: 'amount ' + (val < 0 ? 'neg' : 'pos'), style: 'font-size:13px', text: U.fmtMoney(val) })
        ]));
      });
      updateSummary();
    };
    const summary = U.el('div', { class: 'card pad-sm mt' });
    function updateSummary() {
      let incl = 0;
      txs.forEach(tx => { if (state[tx.id]) incl += M.txPortionAmount(data, tx, accountId); });
      const start = U.num(U.$('#rec-start', body).value);
      const endInput = U.num(U.$('#rec-end', body).value);
      const expect = U.round2(start + incl);
      summary.replaceChildren();
      summary.appendChild(line('Statement starting balance', U.fmtMoney(start)));
      summary.appendChild(line('Cleared in this pass', U.fmtMoney(incl)));
      summary.appendChild(line('Calculated balance', U.fmtMoney(expect), expect === endInput || !U.$('#rec-end', body).value ? 'good' : expect > endInput ? 'bad' : 'warn'));
      if (U.$('#rec-end', body).value) {
        const diff = U.round2(endInput - expect);
        summary.appendChild(line('Difference', U.fmtMoney(diff), diff === 0 ? 'good' : 'bad'));
        if (diff === 0) summary.appendChild(U.el('div', { class: 'good', style: 'font-weight:700;text-align:center;margin-top:6px', text: '✓ Balanced!' }));
        else summary.appendChild(U.el('div', { class: 'fine muted', style: 'text-align:center;margin-top:6px', text: 'Difference shown; check for missing or mis-entered items.' }));
      }
      ['rec-start', 'rec-end'].forEach(id => { const el = U.$('#' + id, body); el.oninput = () => updateSummary(); });
    }
    function line(k, v, tone) { return U.el('div', { class: 'summary-line' }, [U.el('span', { text: k }), U.el('span', { class: 'mono ' + (tone || ''), text: v })]); }

    renderRows();
    body.appendChild(list); body.appendChild(summary);

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    foot.appendChild(U.el('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: () => api.close() }));
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Finish & mark reconciled', onclick: () => {
      const start = U.num(U.$('#rec-start', body).value);
      const end = U.num(U.$('#rec-end', body).value);
      let included = 0;
      txs.forEach(tx => { if (state[tx.id]) { tx.cleared = 'reconciled'; included += U.num(tx.amount); } });
      acct.reconciledStartingBalance = end;
      data.reconciliations.push({
        id: U.uid('rec'), accountId: accountId, date: U.todayISO(),
        startingBalance: start, endingBalance: end, transactionCount: txs.filter(t => t.cleared === 'reconciled').length
      });
      MV.store.emit();
      U.toast('Reconcile saved ✓', 'good');
      api.close();
    } }));
    const api = U.modal({ title: 'Reconcile ' + acct.name, body: body, footer: foot, wide: true });
  };

  /* ================== receipt attach to existing tx ================== */
  L.receiptAttach = async function (tx) {
    const file = await U.pickFile('image/*,.pdf');
    if (file) L.attachReceiptFile(tx, file);
  };
  L.attachReceiptFile = function (tx, file) {
    U.readFileDataURL(file).then(async dataUrl => {
      const rec = { id: U.uid('rec'), name: file.name, mime: file.type, data: dataUrl, ocrText: '', merchant: '', amount: null, date: null, createdAt: new Date().toISOString() };
      MV.store.data.receipts.push(rec);
      tx.receiptId = rec.id;
      MV.store.emit();
      U.toast('Receipt attached', 'good');
      if (file.type.includes('image')) {
        try { const s = await MV.receipts.scan(file); rec.ocrText = s.ocrText; rec.merchant = s.merchant; rec.amount = s.amount; rec.date = s.date; MV.store.emit(); } catch (e) {}
      }
    });
  };

  /* ================== helpers ================== */
  function removeTx(data, tx) {
    if (tx.transferId) data.transactions = data.transactions.filter(t => t.transferId !== tx.transferId);
    data.transactions = data.transactions.filter(t => t.id !== tx.id);
  }
  function uniquePayees() {
    const set = new Set();
    MV.store.data.transactions.forEach(t => { if (t.payeeName) set.add(t.payeeName); set.add(t.payeeId && M.payee(MV.store.data, t.payeeId) ? M.payee(MV.store.data, t.payeeId).name : ''); });
    MV.store.data.payees.forEach(p => p.name && set.add(p.name));
    return Array.from(set).filter(Boolean).sort();
  }
  function fieldWithDatalist(id, label, val) {
    const f = U.el('label', { class: 'field' }, [U.el('span', { text: label })]);
    const input = U.el('input', { id: id, value: val, list: 'payee-list', placeholder: 'Payee / merchant' });
    const dl = U.el('datalist', { id: 'payee-list' });
    uniquePayees().forEach(p => dl.appendChild(U.el('option', { value: p })));
    f.appendChild(input); f.appendChild(dl);
    return f;
  }
  function categorySelect(selected, typeFilter) {
    const data = MV.store.data;
    const s = U.el('select', {});
    s.appendChild(U.el('option', { value: '', text: '— Let me decide / Uncategorized —' }));
    const types = typeFilter ? [typeFilter] : ['expense', 'income'];
    types.forEach(type => {
      const grp = U.el('optgroup', { label: type === 'expense' ? 'Expense' : 'Income' });
      M.categoryOptions(data, type).forEach(o => grp.appendChild(U.el('option', { value: o.id, text: o.label })));
      s.appendChild(grp);
    });
    s.value = selected || '';
    return s;
  }
  function repopulateCategory(sel, keepId, type) {
    const rebuilt = categorySelect(keepId, type);
    sel.replaceChildren();
    Array.from(rebuilt.childNodes).forEach(n => sel.appendChild(n));
  }
  function accountSelect(selected) {
    const data = MV.store.data;
    const s = U.el('select', { id: 'tx-account' });
    data.accounts.forEach(a => s.appendChild(U.el('option', { value: a.id, text: a.name + ' (' + M.accountType(a.type).label + ')' })));
    if (selected) s.value = selected;
    return s;
  }
  function transferSelect(selected) {
    const data = MV.store.data;
    const s = U.el('select', {});
    data.accounts.forEach(a => s.appendChild(U.el('option', { value: a.id, text: a.name + ' (' + M.accountType(a.type).label + ')' })));
    if (selected) s.value = selected;
    return s;
  }
  function field(id, label, val) { return U.el('label', { class: 'field' }, [U.el('span', { text: label }), U.el('input', { id: id, value: val }) ]); }
  function fieldRow(id1, l1, v1, id2, l2, v2) {
    const w = U.el('div', { class: 'field-row' });
    if (typeof v2 === 'object' && v2 && v2.tagName) { w.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: l1 }), U.el('input', { id: id1, value: v1 })])); const lb = U.el('label', { class: 'field' }, [U.el('span', { text: l2 }), v2]); w.appendChild(lb); }
    else w.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: l1 }), U.el('input', { id: id1, value: v1 })]));
    if (!(v2 && typeof v2 === 'object')) w.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: l2 }), U.el('input', { id: id2, value: v2 })]));
    return w;
  }
  function fieldRowCustom(id1, l1, v1, id2, l2, el2) { const w = U.el('div', { class: 'field-row' }); w.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: l1 }), U.el('input', { id: id1, value: v1 })])); w.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: l2 }), el2])); return w; }
  function fieldSelect(id, label, pairs, sel) {
    const f = U.el('label', { class: 'field' }, [U.el('span', { text: label })]);
    const s = U.el('select', { id: id });
    pairs.forEach(([v, l]) => s.appendChild(U.el('option', { value: v, text: l })));
    if (sel) s.value = sel; f.appendChild(s); return f;
  }
  function sel(opts, val) { const s = U.el('select', {}); opts.forEach(o => s.appendChild(U.el('option', { value: o.id, text: o.label }))); if (val) s.value = val; return s; }
  function labelField(id, label, val, textarea) { return U.el('label', { class: 'field' }, [U.el('span', { text: label }), textarea ? U.el('textarea', { id: id, value: val }) : U.el('input', { id: id, value: val })]); }
  function readVals(root) { const out = {}; U.$$('input,select,textarea', root).forEach(el => { out[el.id || el.name] = el.type === 'checkbox' ? el.checked : el.value; }); return out; }
  function transferChip(data, tx) {
    const name = (M.account(data, tx.transferAccountId) || {}).name || '';
    const goal = tx.goalId ? M.goal(data, tx.goalId) : null;
    return '↔ ' + name + (goal && goal.name ? ' · ' + goal.name : '');
  }
  function categoryChip(data, tx) { return M.txCategoryLabel(data, tx); }
  function th(t, align) { return U.el('th', { class: align || 'left', text: t }); }
  function td(content) { const c = U.el('td', {}); if (content) c.appendChild(typeof content === 'string' ? document.createTextNode(content) : content); return c; }
})(window);