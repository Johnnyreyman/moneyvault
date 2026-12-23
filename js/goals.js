/* ============================================================
   goals.js — savings goals with the same links as the debt
   tracker. Transfers into a savings account can be assigned
   to a goal from the transaction dialog.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const G = MV.goals = {};

  G.state = { expanded: {} };

  G.render = function (host) {
    const d = MV.store.data;
    if (!Array.isArray(d.goals)) d.goals = [];
    host.replaceChildren();

    host.appendChild(U.el('div', { class: 'spread wrap mb' }, [
      U.el('div', {}, [
        U.el('h3', { text: '🏦 Savings goals' }),
        U.el('p', { class: 'fine muted', text: 'Name what you are saving for. When you send money to a savings account, assign it to a goal and watch the bar fill up.' })
      ]),
      U.el('button', { class: 'btn btn-primary btn-sm', html: '+ Add goal', onclick: () => G.goalModal(null, host) })
    ]));

    if (!d.goals.length) {
      host.appendChild(U.el('div', { class: 'card empty', html: 'No savings goals yet.<br>Add an emergency fund, a vacation, a down payment — anything you are building toward.' }));
      return;
    }

    host.appendChild(summaryCard(d));
    host.appendChild(planCard(d));

    const order = M.goalOrder(d);
    const focus = M.goalFocus(d);
    const list = U.el('div', { class: 'debt-list mt' });
    order.forEach((goal, i) => list.appendChild(goalCard(d, goal, i + 1, focus && focus.id === goal.id, host)));
    host.appendChild(list);
  };

  function summaryCard(d) {
    const t = M.goalTotals(d);
    const pct = Math.round(t.progress * 100);
    const c = U.el('div', { class: 'card' });
    c.appendChild(U.el('div', { class: 'debt-summary' }, [
      stat('Saved so far', U.fmtMoney(t.saved), 'good', t.active + ' active · ' + t.complete + ' reached'),
      stat('Still to go', U.fmtMoney(t.remaining), t.remaining > 0 ? '' : 'good', pct + '% of ' + U.fmtMoney(t.target)),
      stat('Goals reached', String(t.complete) + ' / ' + t.count, t.complete ? 'good' : '', t.complete === t.count && t.count ? 'every goal is funded' : 'smallest gap first')
    ]));
    c.appendChild(U.el('div', { class: 'bar mt' }, [U.el('i', { style: 'width:' + U.clamp(pct, 0, 100) + '%' })]));
    const cheer = t.remaining <= 0 && t.target > 0
      ? '🏆 Every savings goal is funded. That is a serious win.'
      : pct >= 75 ? '🔥 ' + pct + '% of the way there. Keep sending it to savings!'
      : pct >= 50 ? '💪 More than halfway funded. The habit is working.'
      : pct >= 25 ? '🌟 ' + pct + '% saved. Consistency is the whole trick.'
      : '🌱 ' + U.fmtMoney(t.saved) + ' set aside so far. One transfer at a time.';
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

  function planCard(d) {
    const c = U.el('div', { class: 'card mt' });
    const focus = M.goalFocus(d);
    c.appendChild(U.el('div', { class: 'card-head' }, [U.el('h3', { text: '🎯 Funding plan' })]));
    c.appendChild(U.el('p', { class: 'fine muted', style: 'margin-top:0', text: 'Set a monthly amount on each goal to see when you will get there. Transfers into a savings account can be assigned from the transaction dropdown.' }));
    if (focus) {
      const eta = M.goalEta(d, focus);
      c.appendChild(U.el('div', { class: 'debt-focus' }, [
        U.el('div', { class: 'fine muted', text: 'Closest to done' }),
        U.el('div', { style: 'font-weight:700;font-size:15px', text: focus.name }),
        U.el('div', { class: 'fine muted', text: U.fmtMoney(M.goalRemaining(d, focus)) + ' to go' + (eta.date ? ' · est. ' + U.fmtDate(eta.date) : '') })
      ]));
    }
    const order = M.goalOrder(d).filter(g => !M.goalIsComplete(d, g));
    if (order.length) {
      const wrap = U.el('div', { class: 'table-wrap debt-plan-table' });
      const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, ['Goal', 'Remaining', 'Monthly', 'Estimate'].map(h => U.el('th', { text: h })))));
      const tb = U.el('tbody', {});
      order.forEach(g => {
        const eta = M.goalEta(d, g);
        tb.appendChild(U.el('tr', {}, [
          U.el('td', { text: g.name || 'Goal' }),
          U.el('td', { class: 'mono', text: U.fmtMoney(eta.remaining) }),
          U.el('td', { class: 'mono', text: U.num(g.monthly) ? U.fmtMoney(g.monthly) : '—' }),
          U.el('td', { text: eta.months === 0 ? 'Reached' : (eta.date ? U.fmtDate(eta.date) + (eta.months ? ' (' + eta.months + ' mo)' : '') : 'add a monthly amount') })
        ]));
      });
      tbl.appendChild(tb); wrap.appendChild(tbl); c.appendChild(wrap);
    }
    return c;
  }

  function goalCard(d, goal, rank, isFocus, host) {
    const saved = M.goalSaved(d, goal);
    const pct = Math.round(M.goalProgress(d, goal) * 100);
    const done = M.goalIsComplete(d, goal);
    const isOpen = !!G.state.expanded[goal.id];
    const linked = M.goalTransactions(d, goal);
    const acct = goal.accountId ? M.account(d, goal.accountId) : null;

    const chevron = U.el('span', { class: 'debt-chevron', text: isOpen ? '▾' : '▸' });
    const head = U.el('button', { class: 'debt-head goal-head', type: 'button' }, [
      chevron,
      U.el('span', { class: 'debt-rank', text: done ? '✓' : String(rank) }),
      U.el('div', { class: 'grow', style: 'min-width:0' }, [
        U.el('div', { class: 'row gap wrap' }, [
          U.el('span', { style: 'font-weight:650', text: goal.name || 'Goal' }),
          U.el('span', { class: 'chip', text: M.goalType(goal.type).label }),
          done ? U.el('span', { class: 'chip income', text: 'reached' }) : null,
          isFocus && !done ? U.el('span', { class: 'chip expense', text: 'focus' }) : null,
          acct ? U.el('span', { class: 'chip', text: acct.name }) : null
        ]),
        U.el('div', { class: 'fine muted', text: (goal.contributions || []).length + ' deposit' + ((goal.contributions || []).length === 1 ? '' : 's') + ' · ' + U.fmtMoney(saved) + ' saved' + (linked.length ? ' · ' + linked.length + ' linked' : '') })
      ]),
      U.el('div', { class: 'debt-bal', style: 'text-align:right' }, [
        U.el('div', { class: 'mono ' + (done ? 'good' : ''), text: U.fmtMoney(saved) }),
        U.el('div', { class: 'fine muted', text: pct + '% of ' + U.fmtMoney(U.num(goal.target)) })
      ])
    ]);

    const panel = U.el('div', { class: 'debt-panel' + (isOpen ? '' : ' hidden') });
    panel.appendChild(linkedSection(d, goal, host));
    panel.appendChild(contributionsSection(d, goal, host));
    panel.appendChild(U.el('div', { class: 'row gap wrap mt' }, [
      U.el('button', { class: 'btn btn-sm btn-primary', html: '💰 Add savings', onclick: () => G.contributionModal(goal, host) }),
      U.el('button', { class: 'btn btn-sm', html: '✏ Edit', onclick: () => G.goalModal(goal, host) }),
      U.el('button', { class: 'btn btn-sm btn-ghost', html: '🗑 Delete', onclick: async () => {
        if (await U.confirm('Delete "' + (goal.name || 'this goal') + '" and its deposit history?', { danger: true })) {
          d.goals = d.goals.filter(x => x.id !== goal.id);
          d.transactions.forEach(t => { if (t.goalId === goal.id) t.goalId = null; });
          releaseGoalCategory(d, goal);
          delete G.state.expanded[goal.id];
          MV.store.emit();
        }
      } })
    ]));

    head.addEventListener('click', () => {
      const open = panel.classList.toggle('hidden');
      G.state.expanded[goal.id] = !open;
      chevron.textContent = !open ? '▾' : '▸';
    });

    return U.el('div', { class: 'card pad-sm debt-card' + (isFocus && !done ? ' is-focus' : '') + (done ? ' is-paid' : '') }, [
      head,
      U.el('div', { class: 'bar mt' }, [U.el('i', { style: 'width:' + U.clamp(pct, 0, 100) + '%' })]),
      U.el('p', { class: 'debt-cheer fine', text: M.goalEncouragement(d, goal) }),
      panel
    ]);
  }

  function linkedSection(d, goal, host) {
    const cat = M.goalCategory(d, goal);
    const txs = M.goalTransactions(d, goal);
    const wrap = U.el('div', { class: 'debt-payments' });
    wrap.appendChild(U.el('div', { class: 'spread' }, [
      U.el('b', { class: 'fine', text: 'Linked transactions' }),
      U.el('span', { class: 'fine muted', text: cat ? 'Category: ' + M.categoryFullName(d, cat.id) : 'No category' })
    ]));
    wrap.appendChild(U.el('p', { class: 'fine muted', style: 'margin:4px 0 8px', text: 'Assign a transfer into a savings account from the transaction dropdown, or categorize any transaction as this goal. Linked amounts count toward the goal.' }));

    if (txs.length) {
      const tbl = U.el('table', { class: 'debt-pay-table' });
      const tb = U.el('tbody', {});
      txs.forEach(tx => {
        const amt = M.goalInflow(d, goal, tx);
        const dest = tx.transferAccountId ? M.account(d, tx.transferAccountId) : null;
        tb.appendChild(U.el('tr', {}, [
          U.el('td', { text: U.fmtDate(tx.date) }),
          U.el('td', { text: tx.payeeName || tx.memo || (dest ? '↔ ' + dest.name : '—') }),
          U.el('td', { class: 'mono ' + (amt > 0 ? 'pos' : ''), text: amt ? amt.toFixed(2) : '—' }),
          U.el('td', { style: 'width:34px' }, U.el('button', { class: 'icon-btn', html: '✏', title: 'Edit transaction', onclick: () => MV.ledger.txModal(tx) }))
        ]));
      });
      tbl.appendChild(tb);
      wrap.appendChild(tbl);
    } else {
      wrap.appendChild(U.el('div', { class: 'debt-empty fine muted', text: 'No transactions linked yet.' }));
    }

    if (cat && d.accounts.length) {
      const savingsId = (goal.accountId && M.isSavingsAccount(d, goal.accountId)) ? goal.accountId : ((d.accounts.find(a => a.type === 'savings') || {}).id || null);
      const from = d.accounts.find(a => a.id !== savingsId) || d.accounts[0];
      wrap.appendChild(U.el('div', { class: 'row gap wrap mt' }, [
        U.el('button', { class: 'btn btn-sm', html: '＋ Assign a transaction', onclick: () => MV.ledger.txModal(savingsId ? {
          accountId: from.id, transferAccountId: savingsId, goalId: goal.id
        } : {
          accountId: from.id, categoryId: cat.id, goalId: goal.id
        }) })
      ]));
    }
    return wrap;
  }

  function contributionsSection(d, goal, host) {
    const wrap = U.el('div', { class: 'debt-payments' });
    wrap.appendChild(U.el('div', { class: 'spread' }, [
      U.el('b', { class: 'fine', text: 'Deposits logged' }),
      U.el('span', { class: 'fine muted', text: (goal.contributions || []).length + ' logged' })
    ]));
    const rows = (goal.contributions || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    if (!rows.length) {
      wrap.appendChild(U.el('div', { class: 'debt-empty fine muted', text: 'No deposits logged yet. Add one, or assign a savings transfer from the ledger.' }));
      return wrap;
    }
    const tbl = U.el('table', { class: 'debt-pay-table' });
    const tb = U.el('tbody', {});
    rows.forEach(p => {
      tb.appendChild(U.el('tr', {}, [
        U.el('td', { text: U.fmtDate(p.date) }),
        U.el('td', { class: 'mono pos', text: U.fmtMoney(Math.abs(U.num(p.amount))) }),
        U.el('td', { class: 'fine muted', text: p.note || (p.txId ? 'recorded in ledger' : '') }),
        U.el('td', { style: 'width:34px' }, U.el('button', { class: 'icon-btn', html: '🗑', title: 'Delete deposit', onclick: async () => {
          if (!await U.confirm('Delete this deposit? It will no longer count toward the goal.')) return;
          goal.contributions = (goal.contributions || []).filter(x => x.id !== p.id);
          if (p.txId) d.transactions = d.transactions.filter(t => !(t.id === p.txId || t.transferId === p.txId));
          MV.store.emit();
        } }))
      ]));
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    return wrap;
  }

  function releaseGoalCategory(d, goal) {
    const cat = M.goalCategory(d, goal);
    if (!cat) return;
    const used = d.transactions.some(tx => tx.categoryId === cat.id || (tx.splits || []).some(r => r.categoryId === cat.id));
    if (used) {
      cat.goalId = null;
      cat.temporary = false;
    } else {
      d.categories = d.categories.filter(c => c.id !== cat.id);
    }
  }

  G.goalModal = function (existing, host) {
    const d = MV.store.data;
    const isNew = !existing;
    const goal = existing || {
      id: U.uid('goal'), name: '', type: 'emergency', target: 0, starting: 0, monthly: 0,
      targetDate: '', accountId: '', notes: '', contributions: [], createdAt: new Date().toISOString()
    };
    const f = U.el('div', {});
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Goal name' }), U.el('input', { id: 'goal-name', value: goal.name || '', placeholder: 'e.g. Emergency fund, Vacation' })]));

    const r1 = U.el('div', { class: 'field-row' });
    const typeSel = U.el('select', { id: 'goal-type' });
    M.GOAL_TYPES.forEach(t => typeSel.appendChild(U.el('option', { value: t.id, text: t.label })));
    typeSel.value = goal.type || 'other';
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Type' }), typeSel]));
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Target amount' }), U.el('input', { id: 'goal-target', type: 'number', step: '0.01', min: '0', value: goal.target || '' })]));
    f.appendChild(r1);

    const r2 = U.el('div', { class: 'field-row' });
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Already saved' }), U.el('input', { id: 'goal-starting', type: 'number', step: '0.01', min: '0', value: goal.starting || '', placeholder: '0.00' })]));
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Monthly amount' }), U.el('input', { id: 'goal-monthly', type: 'number', step: '0.01', min: '0', value: goal.monthly || '', placeholder: 'optional' })]));
    f.appendChild(r2);

    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Target date (optional)' }), U.el('input', { id: 'goal-date', type: 'date', value: goal.targetDate || '' })]));

    if (d.accounts.length) {
      const acctSel = U.el('select', { id: 'goal-account' });
      acctSel.appendChild(U.el('option', { value: '', text: '— Any savings account —' }));
      const savings = d.accounts.filter(a => a.type === 'savings');
      const rest = d.accounts.filter(a => a.type !== 'savings');
      (savings.length ? savings : d.accounts).forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name + ' · ' + M.accountType(a.type).label })));
      if (savings.length) rest.forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name + ' · ' + M.accountType(a.type).label })));
      acctSel.value = goal.accountId || '';
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Linked savings account (optional)' }), acctSel]));
    }
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Notes' }), U.el('textarea', { id: 'goal-notes', value: goal.notes || '' })]));

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: isNew ? 'Add a savings goal' : 'Edit savings goal', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: isNew ? 'Add goal' : 'Save changes', onclick: () => {
      const name = f.querySelector('#goal-name').value.trim();
      if (!name) { U.toast('Give this goal a name', 'bad'); return; }
      goal.name = name;
      goal.type = f.querySelector('#goal-type').value;
      goal.target = U.round2(Math.max(0, U.num(f.querySelector('#goal-target').value)));
      goal.starting = U.round2(Math.max(0, U.num(f.querySelector('#goal-starting').value)));
      goal.monthly = U.round2(Math.max(0, U.num(f.querySelector('#goal-monthly').value)));
      goal.targetDate = f.querySelector('#goal-date').value || '';
      const acct = f.querySelector('#goal-account');
      goal.accountId = acct ? (acct.value || null) : null;
      goal.notes = f.querySelector('#goal-notes').value.trim();
      if (isNew) {
        goal.contributions = [];
        goal.createdAt = new Date().toISOString();
        d.goals.push(goal);
      }
      M.ensureGoalCategory(d, goal);
      MV.store.emit();
      api.close();
      if (host) G.render(host);
    } }));
  };

  G.contributionModal = function (goal, host) {
    const d = MV.store.data;
    const f = U.el('div', {});
    f.appendChild(U.el('p', { class: 'soft', style: 'margin:0 0 10px', text: 'Add money toward "' + (goal.name || 'this goal') + '". Every deposit is progress.' }));
    const r1 = U.el('div', { class: 'field-row' });
    const amtInput = U.el('input', { id: 'contrib-amount', type: 'number', step: '0.01', min: '0', value: goal.monthly ? goal.monthly : '' });
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Amount' }), amtInput]));
    r1.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Date' }), U.el('input', { id: 'contrib-date', type: 'date', value: U.todayISO() })]));
    f.appendChild(r1);
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Note (optional)' }), U.el('input', { id: 'contrib-note', placeholder: 'e.g. payday transfer' })]));

    let fromSel = null, toSel = null, ledgerChk = null;
    const savings = d.accounts.filter(a => a.type === 'savings');
    if (d.accounts.length) {
      fromSel = U.el('select', { id: 'contrib-from' });
      fromSel.appendChild(U.el('option', { value: '', text: '— Do not record in ledger —' }));
      d.accounts.forEach(a => fromSel.appendChild(U.el('option', { value: a.id, text: a.name + ' · ' + M.accountType(a.type).label })));
      f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Move money from' }), fromSel]));
      if (savings.length) {
        toSel = U.el('select', { id: 'contrib-to' });
        savings.forEach(a => toSel.appendChild(U.el('option', { value: a.id, text: a.name })));
        if (goal.accountId && savings.some(a => a.id === goal.accountId)) toSel.value = goal.accountId;
        f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Into savings account' }), toSel]));
      }
      ledgerChk = U.el('input', { type: 'checkbox', id: 'contrib-ledger', checked: !!savings.length });
      f.appendChild(U.el('label', { class: 'check' }, [ledgerChk, U.el('span', { text: 'Also create a transaction in my ledger' })]));
    }

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: 'Add to savings goal', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', html: '✓ Add to goal', onclick: () => {
      const amt = Math.abs(U.num(amtInput.value));
      if (!amt) { U.toast('Enter an amount', 'bad'); return; }
      const date = f.querySelector('#contrib-date').value || U.todayISO();
      const note = f.querySelector('#contrib-note').value.trim();
      const contrib = { id: U.uid('contrib'), date: date, amount: U.round2(amt), note: note };
      if (!Array.isArray(goal.contributions)) goal.contributions = [];
      goal.contributions.push(contrib);

      const fromId = fromSel ? fromSel.value : '';
      const toId = toSel ? toSel.value : (goal.accountId || '');
      if (fromId && ledgerChk && ledgerChk.checked) {
        const txId = recordLedgerContribution(d, goal, contrib, fromId, toId);
        if (txId) contrib.txId = txId;
      }
      MV.store.emit();
      api.close();
      const done = M.goalIsComplete(d, goal);
      U.toast(done ? '🎉 ' + (goal.name || 'Goal') + ' is funded!' : '💰 ' + U.fmtMoney(amt) + ' added — ' + U.fmtMoney(M.goalRemaining(d, goal)) + ' to go', 'good', 4500);
      if (host) G.render(host);
    } }));
  };

  function recordLedgerContribution(d, goal, contrib, fromAccountId, toAccountId) {
    const cat = (M.ensureGoalCategory(d, goal) || {}).id || null;
    const name = goal.name || 'Savings goal';
    const savingsId = toAccountId && M.isSavingsAccount(d, toAccountId) ? toAccountId : null;
    if (savingsId && savingsId !== fromAccountId) {
      const outId = U.uid('tx'), inId = U.uid('tx');
      d.transactions.push({
        id: outId, accountId: fromAccountId, date: contrib.date, payeeName: name,
        memo: contrib.note || '', amount: U.round2(-contrib.amount), categoryId: null,
        transferAccountId: savingsId, splits: [], cleared: 'uncleared', transferId: inId,
        goalId: goal.id, receiptId: null, createdAt: new Date().toISOString()
      });
      d.transactions.push({
        id: inId, accountId: savingsId, date: contrib.date, payeeName: name,
        memo: contrib.note || '', amount: U.round2(contrib.amount), categoryId: null,
        transferAccountId: fromAccountId, splits: [], cleared: 'uncleared', transferId: outId,
        goalId: goal.id, receiptId: null, createdAt: new Date().toISOString()
      });
      return inId;
    }
    const id = U.uid('tx');
    d.transactions.push({
      id: id, accountId: fromAccountId, date: contrib.date, payeeName: name,
      memo: contrib.note || '', amount: U.round2(M.isSavingsAccount(d, fromAccountId) ? contrib.amount : -contrib.amount),
      categoryId: M.isSavingsAccount(d, fromAccountId) ? null : cat,
      transferAccountId: null, splits: [], cleared: 'uncleared', goalId: goal.id,
      receiptId: null, createdAt: new Date().toISOString()
    });
    return id;
  }

})(window);
