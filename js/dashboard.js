/* ============================================================
   dashboard.js — home overview
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const D = MV.dashboard = {};

  D.render = function (host) {
    const d = MV.store.data;
    host.replaceChildren();
    const month = U.monthKey(new Date());
    const mRange = M.monthRange(month);

    // greeting
    const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    host.appendChild(U.el('div', {}, [
      U.el('h2', { text: today }),
      U.el('p', { class: 'muted', text: 'Here is your financial picture at a glance.' })
    ]));

    // stat cards
    const nw = M.netWorth(d);
    const totals = M.monthTotals(d, month);
    const grid = U.el('div', { class: 'grid cols-4 mt' }, [
      stat('Net worth', U.fmtMoney(nw.net), nw.net >= 0 ? 'good' : 'bad', 'across all accounts'),
      stat('Income this month', U.fmtMoney(totals.income), 'good', U.monthLabel(month) + ' to date'),
      stat('Spending this month', U.fmtMoney(totals.expense), 'bad', 'all expenses'),
      stat('Budget left', U.fmtMoney(budgetLeftMonth(month, totals)), budgetLeftMonth(month, totals) >= 0 ? '' : 'bad', 'planned − spent')
    ]);
    host.appendChild(grid);

    // two-column layout: accounts + budget progress
    const two = U.el('div', { class: 'grid cols-2 mt' });
    two.appendChild(accountsCard(d));
    two.appendChild(budgetCard(d, month));
    host.appendChild(two);
    if ((d.goals || []).length) host.appendChild(goalsCard(d));

    // recent transactions
    const recent = M.allTransactionsSorted(d).slice(0, 8);
    const recHead = U.el('div', { class: 'section-title' }, [
      U.el('h3', { text: 'Recent transactions' }),
      U.el('button', { class: 'btn btn-sm btn-ghost', text: 'See all →', onclick: () => MV.app.nav('transactions') })
    ]);
    host.appendChild(recHead);
    if (!recent.length) {
      host.appendChild(U.el('div', { class: 'card empty', html: 'Nothing here yet.<br>Import a bank CSV in <b>Accounts</b>, or tap <b>+ Transaction</b>.' }));
    } else {
      const wrap = U.el('div', { class: 'table-wrap' });
      const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, ['Date', 'Account', 'Payee', 'Category', 'Amount'].map(h => U.el('th', { text: h })))));
      const tbody = U.el('tbody', {});
      recent.forEach(t => {
        const acctNames = M.txAccountNames(d, t);
        const amt = U.num(t.amount);
        const firstAcctId = M.txPortionAccountIds(d, t)[0];
        const firstAcct = firstAcctId ? M.account(d, firstAcctId) : null;
        tbody.appendChild(U.el('tr', { style: 'cursor:pointer', onclick: () => MV.app.nav(firstAcct ? 'ledger' : 'transactions', firstAcct ? firstAcct.id : null) }, [
          U.el('td', { text: U.fmtDate(t.date) }),
          U.el('td', { text: acctNames }),
          U.el('td', { text: t.payeeName || (t.transferAccountId ? '↔ Transfer' : '(unknown)') }),
          U.el('td', { text: M.txCategorySummary(d, t) }),
          U.el('td', { class: 'amount ' + (amt < 0 ? 'neg' : 'pos'), text: amt.toFixed(2) })
        ]));
      });
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      host.appendChild(wrap);
    }

    // quick actions
    host.appendChild(U.el('div', { class: 'section-title' }, [U.el('h3', { text: 'Quick actions' })]));
    const qa = U.el('div', { class: 'grid cols-3' });
    [
      ['⬆ Import CSV', 'Pull a bank statement into an account ledger.', () => MV.app.nav('accounts')],
      ['⚖ Reconcile', 'Match your ledger to your bank statement.', () => MV.app.nav('accounts')],
      ['🧾 Scan a receipt', 'OCR a receipt and attach it to a transaction.', () => MV.views.renderReceiptsQuick()],
      ['💵 Add income source', 'Define a paycheck so you can budget.', () => MV.app.nav('budget')],
      ['📅 Build your budget', 'Plan by month or paycheck by paycheck.', () => MV.app.nav('budget')],
      ['🏦 Savings goals', 'Track what you are saving for.', () => MV.app.nav('goals')],
      ['🔐 Lock vault', 'Re-encrypt and lock your data.', () => MV.app.lock()]
    ].forEach(([t, sub, fn]) => qa.appendChild(U.el('button', { class: 'card acct-card', style: 'text-align:left', onclick: fn }, [
      U.el('div', { style: 'font-weight:650;font-size:15px', text: t }),
      U.el('div', { class: 'fine muted', text: sub })
    ])));
    host.appendChild(qa);

    function stat(label, value, tone, sub) { return U.el('div', { class: 'card stat' }, [U.el('div', { class: 'label', text: label }), U.el('div', { class: 'value ' + (tone || ''), text: value }), U.el('div', { class: 'sub', text: sub })]); }
    function goalsCard(data) {
      const t = M.goalTotals(data);
      const pct = Math.round(t.progress * 100);
      const c = U.el('div', { class: 'card mt' });
      c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { text: 'Savings goals' }), U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Goals →', onclick: () => MV.app.nav('goals') })]));
      c.appendChild(U.el('div', { class: 'summary-line' }, [
        U.el('span', { text: U.fmtMoney(t.saved) + ' of ' + U.fmtMoney(t.target) }),
        U.el('span', { class: 'mono', text: pct + '%' })
      ]));
      c.appendChild(U.el('div', { class: 'bar mt' }, [U.el('i', { style: 'width:' + U.clamp(pct, 0, 100) + '%' })]));
      M.goalOrder(data).slice(0, 3).forEach(g => {
        const gp = Math.round(M.goalProgress(data, g) * 100);
        c.appendChild(U.el('div', { class: 'summary-line' }, [
          U.el('span', { text: g.name || 'Goal' }),
          U.el('span', { class: 'mono', text: U.fmtMoney(M.goalSaved(data, g)) + ' / ' + U.fmtMoney(U.num(g.target)) })
        ]));
        c.appendChild(U.el('div', { class: 'bar' }, [U.el('i', { style: 'width:' + U.clamp(gp, 0, 100) + '%' })]));
      });
      return c;
    }
    function accountsCard(data) {
      const c = U.el('div', { class: 'card' });
      c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { text: 'Accounts' }), U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Manage →', onclick: () => MV.app.nav('accounts') })]));
      data.accounts.filter(a => !a.closed).forEach(a => {
        const bal = M.accountBalance(data, a.id);
        c.appendChild(U.el('div', { class: 'summary-line' }, [
          U.el('span', { html: U.escapeHtml(a.name) + ' <span class="fine muted">· ' + U.escapeHtml(M.accountType(a.type).label) + '</span>' }),
          U.el('span', { class: 'mono ' + (bal < 0 ? 'danger' : ''), text: U.fmtMoney(bal) })
        ]));
      });
      if (!data.accounts.filter(a => !a.closed).length) c.appendChild(U.el('div', { class: 'empty', text: 'No accounts yet' }));
      return c;
    }
    function budgetCard(data, month) {
      const c = U.el('div', { class: 'card' });
      c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { text: 'Budget · ' + U.monthLabel(month) }), U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Budget →', onclick: () => MV.app.nav('budget') })]));
      const b = data.budgets.find(x => x.kind === 'monthly' && x.month === month);
      let any = false;
      expenses(d, month).slice(0, 5).forEach(({ cat, planned, spent }) => {
        any = true;
        const pct = planned > 0 ? (spent / planned) * 100 : 1;
        c.appendChild(U.el('div', { style: 'margin:8px 0' }, [
          U.el('div', { class: 'row spread fine' }, [U.el('span', { text: cat.name }), U.el('span', { class: 'mono', text: U.fmtMoney(spent) + ' / ' + U.fmtMoney(planned) })]),
          U.el('div', { class: 'bar mt' }, [U.el('i', { class: spent > planned ? 'over' : '', style: 'width:' + U.clamp(pct, 0, 100) + '%' })])
        ]));
      });
      if (!any) c.appendChild(U.el('div', { class: 'empty', html: 'No budget yet.<br>Set amounts in the Budget tab.' }));
      return c;
    }
    function expenses(data, month) {
      const b = data.budgets.find(x => x.kind === 'monthly' && x.month === month);
      if (!b) return [];
      const { from, to } = M.monthRange(month);
      return Object.keys(b.allocations).map(catId => ({
        cat: M.category(data, catId) || { name: '?', id: catId },
        planned: U.num(b.allocations[catId]),
        spent: M.categorySpend(data, catId, from, to)
      })).filter(x => x.planned > 0).sort((a, b) => b.spent - a.spent);
    }
    function budgetLeftMonth(month, totals) {
      const b = d.budgets.find(x => x.kind === 'monthly' && x.month === month);
      if (!b) return totals.income - totals.expense;
      let planned = 0;
      Object.keys(b.allocations).forEach(k => planned += U.num(b.allocations[k]));
      return U.round2((totals.income || planned) - totals.expense);
    }
  };
})(window);