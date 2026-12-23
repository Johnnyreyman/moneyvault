/* ============================================================
   views.js — Transactions, Receipts, Categories, Settings views
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const V = MV.views = {};
  V.filters = { accountId: '', month: '', q: '' };

  /* ================== TRANSACTIONS ================== */
  V.txTab = V.txTab || 'all';
  V.renderTransactions = function (host) {
    const d = MV.store.data;
    host.replaceChildren();
    host.appendChild(U.el('div', { class: 'tabs mb' }, [
      U.el('button', { class: V.txTab === 'all' ? 'active' : '', text: '≣ All transactions', onclick: () => { V.txTab = 'all'; V.renderTransactions(host); } }),
      U.el('button', { class: V.txTab === 'bills' ? 'active' : '', text: '🧾 Bills / Subscriptions', onclick: () => { V.txTab = 'bills'; V.renderTransactions(host); } })
    ]));
    if (V.txTab === 'bills') return renderBills(host);
    host.appendChild(U.el('h3', { text: 'All transactions' }));

    // filters
    const f = U.el('div', { class: 'row wrap gap mt mb' });
    const acctSel = U.el('select', {});
    acctSel.appendChild(U.el('option', { value: '', text: 'All accounts' }));
    d.accounts.forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name })));
    acctSel.value = V.filters.accountId;
    acctSel.addEventListener('change', () => { V.filters.accountId = acctSel.value; V.renderTransactions(host); });
    const monthSel = U.el('select', {});
    monthSel.appendChild(U.el('option', { value: '', text: 'All months' }));
    makeMonths().forEach(mk => { const o = U.el('option', { value: mk, text: U.monthLabel(mk) }); if (mk === V.filters.month) o.selected = true; monthSel.appendChild(o); });
    monthSel.addEventListener('change', () => { V.filters.month = monthSel.value; V.renderTransactions(host); });
    const q = U.el('input', { type: 'search', placeholder: 'Search payee, memo, category…', value: V.filters.q, style: 'max-width:260px' });
    q.addEventListener('input', U.debounce(() => { V.filters.q = q.value; V.renderTransactions(host); }, 250));
    const clearBtn = U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Clear', onclick: () => { V.filters = { accountId: '', month: '', q: '' }; V.renderTransactions(host); } });
    [U.el('label', { class: 'field', style: 'margin:0', }, [U.el('span', { text: 'Account' }), acctSel]), U.el('label', { class: 'field', style: 'margin:0' }, [U.el('span', { text: 'Month' }), monthSel]), U.el('label', { class: 'field', style: 'margin:0' }, [U.el('span', { text: 'Search' }), q])].forEach(x => f.appendChild(x));
    f.appendChild(U.el('div', { class: 'grow' }));
    f.appendChild(clearBtn);
    f.appendChild(U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Import CSV', onclick: () => MV.importexport.csvModal() }));
    host.appendChild(f);

    let txs = M.allTransactionsSorted(d);
    if (V.filters.accountId) txs = txs.filter(t => M.txPortionAccountIds(d, t).indexOf(V.filters.accountId) >= 0);
    if (V.filters.month) txs = txs.filter(t => t.date.startsWith(V.filters.month));
    if (V.filters.q) {
      const qq = V.filters.q.toLowerCase();
      txs = txs.filter(t =>
        (t.payeeName || '').toLowerCase().includes(qq) ||
        (t.memo || '').toLowerCase().includes(qq) ||
        M.txCategoryLabel(d, t).toLowerCase().includes(qq) ||
        M.txCategorySummary(d, t).toLowerCase().includes(qq) ||
        M.txSplitMemos(t).some(m => m.toLowerCase().includes(qq)));
    }

    if (!txs.length) { host.appendChild(U.el('div', { class: 'card empty', text: 'No transactions match.' })); return; }
    const wrap = U.el('div', { class: 'table-wrap' });
    const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, ['Date', 'Account', 'Payee', 'Category', 'Memo', 'Amount', 'Status', ''].map(h => U.el('th', { text: h })))));
    const tb = U.el('tbody', {});
    txs.forEach(t => {
      const acctNames = M.txAccountNames(d, t);
      const amt = V.filters.accountId ? M.txPortionAmount(d, t, V.filters.accountId) : U.num(t.amount);
      tb.appendChild(U.el('tr', {}, [
        U.el('td', { text: U.fmtDate(t.date) }),
        U.el('td', { text: acctNames }),
        U.el('td', { text: t.payeeName || (t.transferAccountId ? '↔ Transfer' : '(unknown)') }),
        U.el('td', { text: M.txCategorySummary(d, t) }),
        U.el('td', { class: 'muted', text: t.memo || '' }),
        U.el('td', { class: 'amount ' + (amt < 0 ? 'neg' : 'pos'), text: amt.toFixed(2) }),
        U.el('td', {}, U.el('span', { class: 'status-pill st-' + t.cleared, text: t.cleared })),
        U.el('td', {}, U.el('div', { class: 'row gap', style: 'justify-content:flex-end' }, [
          U.el('button', { class: 'icon-btn', html: '✏', title: 'Edit', onclick: () => MV.ledger.txModal(t) }),
          U.el('button', { class: 'icon-btn', html: '🗑', onclick: async () => { if (await U.confirm('Delete?')) { MV.store.data.transactions = MV.store.data.transactions.filter(x => !(x.id === t.id || x.transferId === t.id || (t.transferId && x.transferId === t.transferId))); MV.store.emit(); } } })
        ]))
      ]));
    });
    tbl.appendChild(tb); wrap.appendChild(tbl); host.appendChild(wrap);
  };

  /* ================== BILLS / SUBSCRIPTIONS ================== */
  function renderBills(host) {
    const d = MV.store.data;
    MV.bills.syncDue(d, U.todayISO());
    const freqLabel = (id) => (M.FREQUENCIES.find(x => x.id === id) || {}).label || id;
    host.appendChild(U.el('div', { class: 'spread mb' }, [
      U.el('h3', { text: 'Bills / Subscriptions' }),
      U.el('button', { class: 'btn btn-primary btn-sm', html: '+ Add bill', onclick: () => billModal(null) })
    ]));
    host.appendChild(U.el('p', { class: 'fine muted', text: 'Add recurring bills and subscriptions with their due dates. Due bills are added to the account ledger automatically unless you already entered them.' }));

    const { from, to } = M.monthRange(U.monthKey(new Date()));
    const occ = M.billOccurrences(d, from, to);
    const dueByBill = {};
    occ.forEach(o => { dueByBill[o.bill.id] = o.date; });

    const bills = d.bills || [];
    if (!bills.length) { host.appendChild(U.el('div', { class: 'card empty', text: 'No bills yet. Add your rent, utilities, subscriptions…' })); return; }
    const monthlyTotal = U.round2(bills.filter(b => b.frequency === 'monthly').reduce((s, b) => s + U.num(b.amount), 0));
    host.appendChild(U.el('div', { class: 'row gap mb' }, [
      U.el('span', { class: 'chip', text: bills.length + ' bills' }),
      U.el('span', { class: 'chip expense', text: '~' + U.fmtMoney(monthlyTotal) + '/mo in monthly bills' })
    ]));

    const wrap = U.el('div', { class: 'table-wrap' });
    const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, ['Due next', 'Bill', 'Category', 'Amount', 'Frequency', 'Ledger', ''].map(h => U.el('th', { text: h })))));
    const tb = U.el('tbody', {});
    bills.forEach(b => {
      const next = occ.find(o => o.bill.id === b.id);
      const dueDate = next ? next.date : b.nextDate;
      const recorded = MV.bills.isRecorded(d, b, dueDate);
      const cat = b.categoryId ? M.category(d, b.categoryId) : null;
      tb.appendChild(U.el('tr', {}, [
        U.el('td', { text: U.fmtDate(dueDate) }),
        U.el('td', { text: b.name }),
        U.el('td', { text: cat ? cat.name : '—' }),
        U.el('td', { class: 'amount neg mono', text: U.fmtMoney(-Math.abs(U.num(b.amount))) }),
        U.el('td', { class: 'muted', text: freqLabel(b.frequency) }),
        U.el('td', {}, U.el('span', { class: 'chip ' + (recorded ? 'income' : ''), text: recorded ? 'Added' : 'Not added' })),
        U.el('td', {}, U.el('div', { class: 'row gap', style: 'justify-content:flex-end' }, [
          U.el('button', { class: 'btn btn-sm ' + (recorded ? '' : 'btn-primary'), text: recorded ? 'View transaction' : 'Add transaction', onclick: () => MV.bills.openTransaction(b, dueDate, host) }),
          U.el('button', { class: 'icon-btn', html: '✏', onclick: () => billModal(b) }),
          U.el('button', { class: 'icon-btn', html: '🗑', onclick: async () => { if (await U.confirm('Delete this bill?')) { d.bills = d.bills.filter(x => x.id !== b.id); MV.store.emit(); V.renderTransactions(host); } } })
        ]))
      ]));
    });
    tbl.appendChild(tb); wrap.appendChild(tbl); host.appendChild(wrap);
  }

  function billModal(existing) {
    const d = MV.store.data;
    const b = existing || { id: U.uid('bill'), name: '', amount: 0, categoryId: '', accountId: (d.accounts[0] && d.accounts[0].id) || '', frequency: 'monthly', nextDate: U.todayISO(), notes: '', active: true, addedDates: [] };
    const f = U.el('div', {});
    const nameInput = U.el('input', { id: 'bill-name', value: b.name, placeholder: 'e.g. Rent, Netflix' });
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Bill / subscription name' }), nameInput]));
    const row1 = U.el('div', { class: 'field-row' });
    const amtInput = U.el('input', { id: 'bill-amount', type: 'number', step: '0.01', value: b.amount || '' });
    row1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Amount' }), amtInput]));
    const catSel = U.el('select', { id: 'bill-category' });
    catSel.appendChild(U.el('option', { value: '', text: '— Uncategorized —' }));
    d.categories.filter(c => c.type === 'expense').forEach(c => catSel.appendChild(U.el('option', { value: c.id, text: c.name })));
    catSel.value = b.categoryId || '';
    row1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Category' }), catSel]));
    f.appendChild(row1);
    const row2 = U.el('div', { class: 'field-row' });
    const freqSel = U.el('select', { id: 'bill-freq' });
    M.FREQUENCIES.forEach(o => freqSel.appendChild(U.el('option', { value: o.id, text: o.label })));
    freqSel.value = b.frequency;
    row2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Frequency' }), freqSel]));
    const nextInput = U.el('input', { id: 'bill-next', type: 'date', value: b.nextDate });
    row2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Next due date' }), nextInput]));
    f.appendChild(row2);
    const acctSel = U.el('select', { id: 'bill-account' });
    d.accounts.forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name })));
    acctSel.value = b.accountId || '';
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Pay from account' }), acctSel]));

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: existing ? 'Edit bill' : 'Add bill', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Save', onclick: () => {
      const name = nameInput.value.trim();
      if (!name) { U.toast('Name is required', 'bad'); return; }
      b.name = name; b.amount = U.num(amtInput.value); b.categoryId = catSel.value || null;
      b.frequency = freqSel.value; b.nextDate = nextInput.value || U.todayISO();
      b.accountId = acctSel.value || null; b.active = true;
      if (!Array.isArray(b.addedDates)) b.addedDates = [];
      if (!existing) {
        if (!Array.isArray(d.bills)) d.bills = [];
        d.bills.push(b);
      }
      MV.store.emit(); api.close();
      MV.app.rerender();
    } }));
  }
  V.billModal = billModal;

  function makeMonths() {
    const out = []; const now = new Date();
    for (let i = -12; i <= 2; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')); }
    return out;
  }

  /* ================== RECEIPTS ================== */
  V.renderReceipts = function (host, autoScan) {
    const d = MV.store.data;
    host.replaceChildren();
    host.appendChild(U.el('div', { class: 'spread mb' }, [
      U.el('h3', { text: 'Receipts & documents' }),
      U.el('div', { class: 'row gap' }, [
        U.el('button', { class: 'btn btn-primary btn-sm', html: '🧾 Scan / attach receipt', onclick: () => recInput.click() }),
        U.el('input', { type: 'file', accept: 'image/*', id: 'receipt-input', style: 'display:none' })
      ])
    ]));
    const recInput = U.$('#receipt-input', host);
    recInput.addEventListener('change', () => { if (recInput.files && recInput.files[0]) { scanNew(host, recInput.files[0]); recInput.value = ''; } });
    const list = (d.receipts || []).slice().reverse();
    if (!list.length) host.appendChild(U.el('div', { class: 'card empty', text: 'No receipts yet. Scan a paper receipt or attach a PDF — everything stays encrypted in your vault.' }));
    else {
      const grid = U.el('div', { class: 'grid cols-3' });
      list.forEach(r => grid.appendChild(receiptCard(r, host)));
      host.appendChild(grid);
    }
    if (autoScan) scanNew(host);

    function receiptCard(r, host2) {
      const img = (r.data || '').startsWith('data:image') ? U.el('img', { class: 'receipt-thumb', src: r.data }) : U.el('div', { class: 'receipt-thumb', style: 'display:grid;place-items:center;color:var(--muted)', text: r.mime && r.mime.includes('pdf') ? 'PDF' : 'DOC' });
      const tx = d.transactions.find(t => t.receiptId === r.id);
      const card = U.el('div', { class: 'card pad-sm' }, [
        U.el('div', { class: 'row gap mb' }, [img, U.el('div', { class: 'grow' }, [
          U.el('div', { style: 'font-weight:650', text: r.merchant || r.name || 'Receipt' }),
          U.el('div', { class: 'fine muted', text: (r.amount ? U.fmtMoney(r.amount) : (r.date ? '' : 'No amount parsed')) + (r.date ? ' · ' + U.fmtDate(r.date) : '') })
        ])]),
        U.el('div', { class: 'spread' }, [
          U.el('span', { class: 'fine muted', text: tx ? 'Linked to tx ' + (tx.payeeName || U.fmtDate(tx.date)) : 'Not linked' }),
          U.el('div', { class: 'row gap' }, [
            tx ? U.el('button', { class: 'btn btn-sm btn-ghost', text: 'View tx', onclick: () => { const acct = M.account(d, tx.accountId); if (acct) MV.ledger.renderLedger(host && host.parentElement, acct.id); } }) : U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Link', onclick: () => MV.ledger.txModal({ accountId: d.accounts[0] && d.accounts[0].id, payeeName: r.merchant, date: r.date, categoryId: null, amount: r.amount ? (r.amount > 0 ? r.amount : r.amount) : '' }) }),
            U.el('button', { class: 'btn btn-sm btn-ghost', text: 'OCR text', onclick: () => U.modal({ title: 'OCR text', body: U.el('pre', { class: 'fine', style: 'white-space:pre-wrap;max-height:40vh;overflow:auto', text: r.ocrText || 'No text captured.' }) }) }),
            U.el('button', { class: 'icon-btn', html: '🗑', onclick: async () => { if (await U.confirm('Delete this receipt?')) { d.receipts = d.receipts.filter(x => x.id !== r.id); d.transactions.forEach(t => { if (t.receiptId === r.id) t.receiptId = null; }); MV.store.emit(); } } })
          ])
        ])
      ]);
      return card;
    }

    async function scanNew(host2, file) {
      const rec = { id: U.uid('rec'), name: file.name, mime: file.type, data: '', ocrText: '', merchant: '', amount: null, date: null, createdAt: new Date().toISOString() };
      if (file.type === 'application/pdf' || !file.type.includes('image')) {
        rec.data = await U.readFileDataURL(file);
        d.receipts.push(rec);
        MV.store.emit();
        U.toast('Document attached', 'good');
        return;
      }
      U.busy(true, 'Reserving receipt…');
      rec.data = await U.readFileDataURL(file);
      d.receipts.push(rec);
      MV.store.emit();
      try {
        const r = await MV.receipts.scan(file, p => U.busy(true, 'Reading receipt ' + Math.round(p * 100) + '%…'));
        rec.merchant = r.merchant; rec.amount = r.amount; rec.date = r.date; rec.ocrText = r.ocrText;
        MV.store.emit();
        U.toast('Scanned: ' + (r.merchant || 'receipt'), 'good');
        // offer to turn into transaction
        const ok = await U.confirm('Create a transaction from this receipt? ', { title: 'Scanned receipt', ok: 'Yes, create' });
        if (ok) MV.ledger.txModal({ accountId: d.accounts[0] && d.accounts[0].id, payeeName: r.merchant, date: r.date || U.todayISO(), amount: r.amount ? -Math.abs(r.amount) : '0.00', receiptId: rec.id });
      } catch (e) {
        console.error(e);
        U.toast('OCR failed: ' + e.message, 'warn');
      } finally { U.busy(false); }
    }
  };
  V.renderReceiptsQuick = function () { MV.app.nav('receipts'); setTimeout(() => V.renderReceipts(document.getElementById('view'), true), 50); };

  /* ================== CATEGORIES ================== */
  V.renderCategories = function (host) {
    const d = MV.store.data;
    host.replaceChildren();
    host.appendChild(U.el('h3', { text: 'Categories' }));
    host.appendChild(U.el('div', { class: 'grid cols-2 mt' }, ['expense', 'income'].map(type => repo(type, host))));

    function repo(type, host2) {
      const card = U.el('div', { class: 'card' });
      card.appendChild(U.el('div', { class: 'card-head' }, [
        U.el('h3', { text: type === 'expense' ? 'Expense' : 'Income' }),
        U.el('div', { class: 'row gap' }, [
          U.el('button', { class: 'btn btn-sm btn-ghost', text: '+ Parent', onclick: () => addCategory(type, null, host2) })
        ])
      ]));
      const groups = d.categories.filter(c => c.type === type && !c.parentId);
      if (!groups.length) card.appendChild(U.el('div', { class: 'empty', text: 'No categories yet.' }));
      groups.forEach(g => {
        const children = d.categories.filter(c => c.parentId === g.id);
        card.appendChild(U.el('div', { class: 'row gap', style: 'padding:6px 0' }, [
          U.el('span', { class: 'dot', style: 'background:' + U.escapeHtml(g.color || '#999') }),
          U.el('b', { class: 'grow', text: g.name }),
          g.system ? U.el('span', { class: 'fine muted', text: 'default' }) : null,
          U.el('button', { class: 'btn btn-sm btn-ghost', text: '+ child', onclick: () => addCategory(type, g, host2) }),
          g.system ? null : U.el('button', { class: 'icon-btn', html: '✏', onclick: () => editCategory(g, host2) }),
          U.el('button', { class: 'icon-btn', html: '🗑', onclick: async () => {
            if (await U.confirm('Delete parent "' + g.name + '"? Children will become top-level.')) {
              d.categories.forEach(c => { if (c.parentId === g.id) c.parentId = null; });
              d.categories = d.categories.filter(c => c.id !== g.id);
              MV.store.emit();
            }
          } })
        ]));
        children.forEach(c => {
          card.appendChild(U.el('div', { class: 'row gap', style: 'padding:5px 0 5px 28px;font-size:13px' }, [
            U.el('span', { class: 'dot', style: 'background:' + U.escapeHtml(c.color || '#999') }),
            U.el('span', { class: 'grow', text: c.name }),
            c.debtId ? U.el('span', { class: 'chip', text: 'debt' }) : null,
            c.goalId ? U.el('span', { class: 'chip', text: 'goal' }) : null,
            U.el('span', { class: 'chip ' + (c.type === 'income' ? 'income' : 'expense'), text: c.type === 'income' ? 'income' : 'expense' }),
            U.el('button', { class: 'icon-btn', html: '✏', onclick: () => editCategory(c, host2) }),
            U.el('button', { class: 'icon-btn', html: '🗑', onclick: async () => {
              if (!await U.confirm('Delete "' + c.name + '"?' + (c.debtId ? ' This unlinks it from its debt.' : '') + (c.goalId ? ' This unlinks it from its goal.' : ''))) return;
              if (c.debtId) {
                const debt = (d.debts || []).find(x => x.id === c.debtId);
                if (debt) debt.categoryId = null;
              }
              if (c.goalId) {
                const goal = (d.goals || []).find(x => x.id === c.goalId);
                if (goal) goal.categoryId = null;
              }
              d.categories = d.categories.filter(x => x.id !== c.id);
              MV.store.emit();
            } })
          ]));
        });
      });
      return card;
    }
    async function addCategory(type, parent, host2) {
      const name = await U.prompt((parent ? 'New child under "' + parent.name + '":' : 'New ' + type + ' parent category:'), '', { title: 'New category' });
      if (!name) return;
      const c = { id: U.uid('cat'), name: name, type: type, parentId: parent ? parent.id : null, color: U.colorFromString(name), budgetable: type === 'expense', system: false };
      MV.store.data.categories.push(c);
      MV.store.emit();
    }
    async function editCategory(cat, host2) {
      const name = await U.prompt('Rename category:', cat.name, { title: 'Rename category' });
      if (!name || !name.trim()) return;
      cat.name = name.trim();
      if (cat.debtId) {
        const debt = (d.debts || []).find(x => x.id === cat.debtId);
        if (debt) debt.name = cat.name;
      }
      if (cat.goalId) {
        const goal = (d.goals || []).find(x => x.id === cat.goalId);
        if (goal) goal.name = cat.name;
      }
      MV.store.emit();
    }
  };

  /* ================== SETTINGS ================== */
  V.renderSettings = function (host) {
    const d = MV.store.data;
    host.replaceChildren();

    host.appendChild(U.el('h3', { text: 'Settings' }));

    // Vault / security
    const vaultCard = U.el('div', { class: 'card mt' });
    vaultCard.appendChild(U.el('h3', { class: 'mb', text: '🔐 Vault & security' }));
    vaultCard.appendChild(U.el('div', { class: 'summary-line' }, [U.el('span', { text: 'Vault name' }), U.el('span', { class: 'mono', text: d.meta.name })]));
    vaultCard.appendChild(U.el('div', { class: 'summary-line' }, [U.el('span', { text: 'Encryption' }), U.el('span', { class: 'mono', text: 'AES-256-GCM · PBKDF2(' + MV.crypto.ITERATIONS + ')' })]));
    vaultCard.appendChild(U.el('div', { class: 'summary-line' }, [U.el('span', { text: 'Accounts' }), U.el('span', { text: d.accounts.length + ' · ' + d.transactions.length + ' transactions' })]));
    vaultCard.appendChild(U.el('div', { class: 'row gap wrap mt' }, [
      U.el('button', { class: 'btn btn-sm', text: 'Change master password', onclick: changePassword }),
      U.el('button', { class: 'btn btn-sm', text: 'Save vault (download)', onclick: async () => { await MV.store.saveCurrent(); } }),
      U.el('button', { class: 'btn btn-sm', text: 'Save to a cloud folder…', onclick: async () => { try { await MV.store.chooseLocation(); U.toast('Vault saved to your chosen location', 'good'); } catch (e) { console.error(e); U.toast('Cancelled or failed: ' + e.message, 'warn'); } } }),
      U.el('button', { class: 'btn btn-sm', text: 'Lock now', onclick: () => MV.app.lock() })
    ]));
    vaultCard.appendChild(U.el('p', { class: 'fine muted mt', html: '<b>How cloud sync works:</b> your vault is one encrypted file. Save it into Dropbox / Google Drive / OneDrive / Nextcloud and it syncs on every save. Re-open it on any device with your master password — the file contents stay encrypted end-to-end.' }));
    host.appendChild(vaultCard);

    // Preferences
    const pref = U.el('div', { class: 'card mt' });
    pref.appendChild(U.el('h3', { class: 'mb', text: 'Preferences' }));
    const curSel = U.el('select', { id: 'set-currency' });
    currencies().forEach(([code]) => curSel.appendChild(U.el('option', { value: code, text: code })));
    curSel.value = d.settings.currency || 'USD';
    curSel.addEventListener('change', () => { d.settings.currency = curSel.value; MV.store.emit(); U.toast('Currency set to ' + curSel.value, 'good'); });
    pref.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Currency' }), curSel]));

    const themeSel = U.el('select', { id: 'set-theme' });
    [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto (system)']].forEach(([v, l]) => themeSel.appendChild(U.el('option', { value: v, text: l })));
    themeSel.value = d.settings.theme || 'light';
    themeSel.addEventListener('change', () => { d.settings.theme = themeSel.value; applyTheme(); MV.store.emit(); });
    pref.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Theme' }), themeSel]));
    host.appendChild(pref);

    // Import/export
    const ie = U.el('div', { class: 'card mt' });
    ie.appendChild(U.el('h3', { class: 'mb', text: '⇄ Import / export' }));
    ie.appendChild(U.el('p', { class: 'fine muted mb', text: 'Similar to KeePassXC: your data lives in one portable encrypted file. These tools let you get data in and out.' }));
    const btns = U.el('div', { class: 'row wrap gap' });
    [['Import CSV…', () => MV.importexport.csvModal()], ['Import QIF…', () => MV.importexport.qifModal()], ['Export CSV (all)', () => MV.importexport.exportCSV()], ['Export QIF (all accounts)', () => { d.accounts.forEach(a => MV.importexport.exportQIF(a.id)); }], ['Backup JSON (readable)', () => MV.importexport.backupJSON()], ['Restore JSON backup…', () => MV.importexport.importBackup()]].forEach(([t, fn]) => btns.appendChild(U.el('button', { class: 'btn btn-sm', text: t, onclick: fn })));
    ie.appendChild(btns);
    host.appendChild(ie);

    // Setup
    const setup = U.el('div', { class: 'card mt' });
    setup.appendChild(U.el('h3', { class: 'mb', text: 'Setup' }));
    setup.appendChild(U.el('button', { class: 'btn btn-sm', text: 'Re-run first-time wizard (add accounts, income, etc.)', onclick: () => MV.wizard.show(d, { buttonText: 'Save changes' }) }));
    host.appendChild(setup);

    // Danger zone
    const dz = U.el('div', { class: 'card mt' });
    dz.appendChild(U.el('h3', { class: 'mb danger', text: 'Danger zone' }));
    dz.appendChild(U.el('div', { class: 'row gap wrap' }, [
      U.el('button', { class: 'btn btn-sm btn-danger', text: 'Wipe this device cache', onclick: async () => { await MV.store.clearCache(); U.toast('Device cache cleared', 'good'); } }),
      U.el('button', { class: 'btn btn-sm btn-danger', text: 'Recreate demo data', onclick: async () => { if (await U.confirm('Replace everything with fresh sample data?', { danger: true })) { const name = (await U.prompt('Vault name:', 'My Finances', { title: 'Vault name' })) || 'My Finances'; MV.store.data = MV.model.sanitizeData(MV.model.defaultData(name)); MV.store.data.meta.wizardComplete = true; seedDemo(); MV.store.emit(); U.toast('Demo data created', 'good'); } } })
    ]));
    host.appendChild(dz);

    function changePassword() {
      const f = U.el('div', {});
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'New master password' }), U.el('input', { id: 'pw1', type: 'password', value: '' })]));
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Confirm new password' }), U.el('input', { id: 'pw2', type: 'password', value: '' })]));
      f.appendChild(U.el('span', { id: 'pw-strength', class: 'fine' }));
      f.querySelector('#pw1').addEventListener('input', e => { const s = MV.crypto.passwordStrength(e.target.value); f.querySelector('#pw-strength').textContent = 'Strength: ' + s.label; });
      const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
      const api = U.modal({ title: 'Change master password', body: f, footer: foot });
      foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Change password', onclick: async () => {
        const a = f.querySelector('#pw1').value, b = f.querySelector('#pw2').value;
        if (a.length < 8) { U.toast('Use at least 8 characters', 'bad'); return; }
        if (a !== b) { U.toast('Passwords do not match', 'bad'); return; }
        await MV.store.changePassword(a);
        U.toast('Master password changed', 'good');
        api.close();
      } }));
    }

    function applyTheme() {
      const t = d.settings.theme || 'light';
      const isDark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', isDark ? '#0b1020' : '#0f766e');
    }
  };

  function currencies() {
    return [['USD', 'US Dollar'], ['EUR', 'Euro'], ['GBP', 'British Pound'], ['CAD', 'Canadian Dollar'], ['AUD', 'Australian Dollar'], ['JPY', 'Japanese Yen'], ['CNY', 'Chinese Yuan'], ['CHF', 'Swiss Franc'], ['INR', 'Indian Rupee'], ['BRL', 'Brazilian Real'], ['MXN', 'Mexican Peso'], ['SEK', 'Swedish Krona'], ['NOK', 'Norwegian Krone'], ['DKK', 'Danish Krone'], ['PLN', 'Polish Zloty'], ['CZK', 'Czech Koruna'], ['HUF', 'Hungarian Forint'], ['RON', 'Romanian Leu'], ['TRY', 'Turkish Lira'], ['ZAR', 'South African Rand'], ['SGD', 'Singapore Dollar'], ['HKD', 'Hong Kong Dollar'], ['NZD', 'New Zealand Dollar'], ['KRW', 'South Korean Won'], ['THB', 'Thai Baht'], ['PHP', 'Philippine Peso'], ['IDR', 'Indonesian Rupiah'], ['MYR', 'Malaysian Ringgit'], ['VND', 'Vietnamese Dong'], ['ILS', 'Israeli Shekel'], ['AED', 'UAE Dirham'], ['SAR', 'Saudi Riyal'], ['UAH', 'Ukrainian Hryvnia']];
  }
  function seedDemo() {
    const d = MV.store.data;
    const catById = (name) => { const c = d.categories.find(x => x.name.toLowerCase() === name.toLowerCase()); return c ? c.id : null; };
    const mk = (name, type, bal, bank, num) => { const a = { id: U.uid('acct'), name: name, type: type, bankName: bank, accountNumber: num, routingNumber: '001000', holderName: '', openingBalance: bal, openingDate: U.toISO(U.addDays(new Date(), -90)), notes: '', closed: false }; d.accounts.push(a); return a.id; };
    const sav = mk('Main Checking', 'checking', 2500, 'Community Bank', '8931 0293');
    const cre = mk('Credit Card', 'credit', -420, 'Visa Ultimate', '5532 8841');
    d.schedules.push({ id: U.uid('sch'), name: 'Main job salary', amount: 1400, frequency: 'biweekly', nextDate: U.toISO(U.addDays(new Date(), 3)), accountId: sav, dates: [], notes: '' });
    const t = (acctId, daysAgo, payee, amount, cat, cleared) => d.transactions.push({ id: U.uid('tx'), accountId: acctId, date: U.toISO(U.addDays(new Date(), -daysAgo)), payeeName: payee, memo: '', amount: amount, categoryId: catById(cat), splits: [], transferAccountId: null, cleared: cleared, receiptId: null, createdAt: new Date().toISOString() });
    t(sav, 0, 'Acme Corp - Payroll', 1400, 'Salary', 'reconciled');
    t(sav, 1, 'Grocery Plus', -86.42, 'Groceries', 'reconciled');
    t(sav, 2, 'City Gas & Electric', -74.10, 'Utilities', 'cleared');
    t(cre, 3, 'Starbucks', -6.20, 'Coffee', 'cleared');
    t(sav, 4, 'Netflix', -15.49, 'Subscriptions', 'cleared');
    t(cre, 5, 'Shell Station', -48.00, 'Fuel', 'uncleared');
    t(sav, 6, 'Transfer to savings', -200, null, 'cleared');
    // savings account for the transfer
    const savAcct = mk('Savings', 'savings', 5000, 'Community Bank', '0912 8850');
    d.transactions.push({ id: U.uid('tx'), accountId: savAcct, date: U.toISO(U.addDays(new Date(), -6)), payeeName: 'Transfer from Checking', memo: '', amount: 200, splits: [], transferAccountId: sav, cleared: 'cleared', receiptId: null, createdAt: new Date().toISOString() });
  }
  MV.seedDemo = seedDemo;
})(window);