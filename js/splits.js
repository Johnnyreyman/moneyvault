/* ============================================================
   splits.js — split transaction editor
   Lets one transaction be divided across several categories.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const S = MV.splits = {};

  /* editor({ data, type, total, rows, accountId }) -> { el, getRows, setTotal, setType } */
  S.editor = function (opts) {
    opts = opts || {};
    const data = opts.data || (MV.store && MV.store.data) || { categories: [], accounts: [] };
    let type = opts.type || 'expense';
    let total = Math.abs(U.num(opts.total));
    let defaultAccount = opts.accountId || (data.accounts && data.accounts[0] && data.accounts[0].id) || '';
    let rows = (opts.rows || []).map(r => ({
      accountId: r.accountId || defaultAccount,
      categoryId: r.categoryId || '',
      amount: Math.abs(U.num(r.amount)),
      memo: (r.memo || '').trim()
    }));

    const el = U.el('div', { class: 'split-editor' });
    const head = U.el('div', { class: 'split-head' }, [
      U.el('span', { text: 'Account' }),
      U.el('span', { text: 'Category' }),
      U.el('span', { text: 'Amount' }),
      U.el('span', { text: 'Note' }),
      U.el('span', {})
    ]);
    const rowsEl = U.el('div', { class: 'split-rows' });
    const addBtn = U.el('button', { type: 'button', class: 'btn btn-sm split-add', text: '+ Add split', onclick: () => addRow({ amount: remaining() }) });
    const balBtn = U.el('button', { type: 'button', class: 'btn btn-sm btn-ghost split-bal', text: 'Balance remaining', onclick: () => balance() });
    const totals = U.el('div', { class: 'card pad-sm mt' }, [
      U.el('div', { class: 'summary-line' }, [U.el('span', { text: 'Allocated' }), U.el('span', { class: 'mono split-allocated', text: U.fmtMoney(0) })]),
      U.el('div', { class: 'summary-line' }, [U.el('span', { text: 'Transaction total' }), U.el('span', { class: 'mono split-total', text: U.fmtMoney(0) })]),
      U.el('div', { class: 'summary-line total' }, [U.el('span', { text: 'Remaining' }), U.el('span', { class: 'mono split-remain', text: U.fmtMoney(0) })])
    ]);
    el.appendChild(head);
    el.appendChild(rowsEl);
    el.appendChild(U.el('div', { class: 'row gap wrap mt' }, [addBtn, balBtn]));
    el.appendChild(totals);

    function allocated() {
      return U.round2(rows.reduce((s, r) => s + Math.abs(U.num(r.amount)), 0));
    }
    function remaining() {
      return U.round2(total - allocated());
    }

    function accountSelect(row) {
      const sel = U.el('select', { class: 'split-acct', 'aria-label': 'Split account' });
      M.accountOptions(data).forEach(o => sel.appendChild(U.el('option', { value: o.id, text: o.label })));
      sel.value = row.accountId || defaultAccount;
      if (!sel.value && sel.options.length) sel.selectedIndex = 0;
      sel.addEventListener('change', () => { row.accountId = sel.value; });
      return sel;
    }

    function catSelect(row) {
      const sel = U.el('select', { class: 'split-cat', 'aria-label': 'Split category' });
      sel.appendChild(U.el('option', { value: '', text: '— Uncategorized —' }));
      M.categoryOptions(data, type).forEach(o => sel.appendChild(U.el('option', { value: o.id, text: o.label })));
      sel.value = row.categoryId || '';
      sel.addEventListener('change', () => { row.categoryId = sel.value; });
      return sel;
    }

    function render() {
      rowsEl.replaceChildren();
      rows.forEach((row, i) => {
        const amt = U.el('input', { class: 'split-amt', type: 'number', step: '0.01', min: '0', 'aria-label': 'Split amount', value: row.amount === 0 ? '' : U.round2(row.amount) });
        amt.addEventListener('input', () => { row.amount = Math.abs(U.num(amt.value)); update(); });
        const memo = U.el('input', { class: 'split-memo', type: 'text', placeholder: 'Note', 'aria-label': 'Split note', value: row.memo });
        memo.addEventListener('input', () => { row.memo = memo.value; });
        const del = U.el('button', { type: 'button', class: 'icon-btn split-del', html: '🗑', title: 'Remove split', onclick: () => { rows.splice(i, 1); render(); } });
        rowsEl.appendChild(U.el('div', { class: 'split-row' }, [accountSelect(row), catSelect(row), amt, memo, del]));
      });
      if (!rows.length) {
        rowsEl.appendChild(U.el('p', { class: 'fine muted', text: 'No splits yet — add one to divide this transaction.' }));
      }
      update();
    }

    function update() {
      const alloc = allocated();
      const rem = remaining();
      U.$('.split-allocated', totals).textContent = U.fmtMoney(alloc);
      U.$('.split-total', totals).textContent = U.fmtMoney(total);
      const remEl = U.$('.split-remain', totals);
      remEl.textContent = U.fmtMoney(rem);
      remEl.classList.remove('good', 'bad');
      if (Math.abs(rem) < 0.005) remEl.classList.add('good');
      else if (rem < 0) remEl.classList.add('bad');
    }

    function addRow(row) {
      rows.push({
        accountId: (row && row.accountId) || defaultAccount,
        categoryId: (row && row.categoryId) || '',
        amount: row && row.amount ? Math.abs(U.num(row.amount)) : 0,
        memo: (row && row.memo) || ''
      });
      render();
    }

    function balance() {
      if (!rows.length) { addRow({ amount: total }); return; }
      const others = rows.slice(0, -1).reduce((s, r) => s + Math.abs(U.num(r.amount)), 0);
      const rem = U.round2(total - others);
      rows[rows.length - 1].amount = rem > 0 ? rem : 0;
      render();
    }

    function setTotal(v) {
      total = Math.abs(U.num(v));
      update();
    }

    function setType(t) {
      type = t || 'expense';
      const ids = new Set(M.categoryOptions(data, type).map(o => o.id));
      rows.forEach(r => { if (r.categoryId && !ids.has(r.categoryId)) r.categoryId = ''; });
      render();
    }

    function setDefaultAccount(id) {
      if (id) defaultAccount = id;
    }

    // non-zero splits, ready to be signed by the caller
    function getRows() {
      return rows
        .filter(r => Math.abs(U.num(r.amount)) > 0)
        .map(r => ({
          accountId: r.accountId || defaultAccount,
          categoryId: r.categoryId,
          amount: U.round2(Math.abs(U.num(r.amount))),
          memo: (r.memo || '').trim()
        }));
    }

    render();
    return {
      el: el,
      getRows: getRows,
      setTotal: setTotal,
      setType: setType,
      setDefaultAccount: setDefaultAccount,
      addRow: addRow,
      count: () => rows.length,
      allocated: allocated,
      remaining: remaining
    };
  };
})(window);
