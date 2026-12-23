/* ============================================================
   budget.js — monthly AND per-paycheck budgeting
   Income sources ("paychecks") can have their own allocation plan;
   the monthly view aggregates the same categories across the month.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const B = MV.budget = {};

  B.state = { mode: 'monthly', month: U.monthKey(new Date()) };

  /* ---------- allocation helpers ---------- */
  B.monthlyBudget = function (monthKey) {
    const d = MV.store.data;
    let b = d.budgets.find(x => x.kind === 'monthly' && x.month === monthKey);
    if (!b) { b = { id: U.uid('bud'), kind: 'monthly', month: monthKey, allocations: {} }; d.budgets.push(b); }
    return b;
  };
  B.paycheckPlan = function (scheduleId, date) {
    const d = MV.store.data;
    let p = d.paycheckPlans.find(x => x.scheduleId === scheduleId && x.date === date);
    if (!p) { p = { id: U.uid('bpp'), scheduleId: scheduleId, date: date, allocations: {} }; d.paycheckPlans.push(p); }
    return p;
  };
  B.findPaycheckPlan = function (scheduleId, date) {
    return MV.store.data.paycheckPlans.find(x => x.scheduleId === scheduleId && x.date === date) || null;
  };
  B.planKey = function (scheduleId, date) { return scheduleId + '|' + date; };
  B.sumAllocations = function (alloc) {
    return U.round2(Object.keys(alloc || {}).reduce((s, k) => s + U.num(alloc[k]), 0));
  };
  B.budgetableCategories = function () {
    const d = MV.store.data;
    const leaves = [];
    d.categories.filter(c => c.type === 'expense' && c.budgetable !== false && !c.parentId).forEach(top => {
      const children = d.categories.filter(c => c.parentId === top.id);
      if (children.length) {
        children.forEach(c => leaves.push(c));
      } else {
        leaves.push(top);
      }
    });
    return leaves;
  };
  B.expenseLeaves = function () {
    return B.budgetableCategories();
  };

  B.monthIncome = function (monthKey) {
    const { from, to } = M.monthRange(monthKey);
    const sched = MV.store.data.schedules;
    let total = 0, count = 0;
    sched.forEach(s => { M.expandSchedule(s, from, to).forEach(() => { total += U.num(s.amount); count++; }); });
    return { total: U.round2(total), count: count };
  };
  B.monthPaychecks = function (monthKey) {
    const { from, to } = M.monthRange(monthKey);
    const out = [];
    MV.store.data.schedules.forEach(s => {
      M.expandSchedule(s, from, to).forEach(date => {
        out.push({ schedule: s, date: date, amount: U.num(s.amount) });
      });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  };

  B.paycheckSources = function (monthKey) {
    const out = {};
    B.monthPaychecks(monthKey).forEach(c => {
      const p = B.findPaycheckPlan(c.schedule.id, c.date);
      if (!p) return;
      Object.keys(p.allocations || {}).forEach(catId => {
        const amt = U.num(p.allocations[catId]);
        if (!amt) return;
        (out[catId] = out[catId] || []).push({
          scheduleId: c.schedule.id,
          scheduleName: c.schedule.name,
          date: c.date,
          amount: amt
        });
      });
    });
    Object.keys(out).forEach(catId => out[catId].sort((a, b) => a.date < b.date ? -1 : 1));
    return out;
  };

  B.assignedByCategory = function (monthKey) {
    const out = {};
    B.monthPaychecks(monthKey).forEach(c => {
      const p = B.findPaycheckPlan(c.schedule.id, c.date);
      if (!p) return;
      Object.keys(p.allocations || {}).forEach(catId => {
        out[catId] = U.round2((out[catId] || 0) + U.num(p.allocations[catId]));
      });
    });
    return out;
  };

  function previousMonthKey(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    return U.monthKey(new Date(y, m - 2, 1));
  }

  function validAllocations(source) {
    const valid = new Set(pavedCategories().map(c => c.id));
    const out = {};
    Object.keys(source || {}).forEach(catId => {
      const amt = U.round2(U.num(source[catId]));
      if (amt && valid.has(catId)) out[catId] = amt;
    });
    return out;
  }

  function copyMonthlyBudget(host) {
    const d = MV.store.data;
    const prevKey = previousMonthKey(B.state.month);
    const prev = d.budgets.find(x => x.kind === 'monthly' && x.month === prevKey);
    const allocations = validAllocations(prev && prev.allocations);
    if (!Object.keys(allocations).length) {
      U.toast('No monthly budget found for ' + U.monthLabel(prevKey) + '.', 'warn');
      return;
    }
    const current = B.monthlyBudget(B.state.month);
    const hasCurrent = Object.keys(current.allocations || {}).some(catId => U.num(current.allocations[catId]) !== 0);
    const apply = () => {
      current.allocations = allocations;
      MV.store.emit();
      B.render(host);
      U.toast('Copied last month\'s budget into ' + U.monthLabel(B.state.month) + '.', 'good');
    };
    if (!hasCurrent) { apply(); return; }
    U.confirm('Replace this month\'s planned amounts with the budget from ' + U.monthLabel(prevKey) + '?', { title: 'Copy last month\'s budget', ok: 'Copy budget' }).then(ok => { if (ok) apply(); });
  }

  function copyPaycheckPlans(host) {
    const prevKey = previousMonthKey(B.state.month);
    const current = B.monthPaychecks(B.state.month);
    if (!current.length) { U.toast('No scheduled paychecks this month.', 'warn'); return; }
    const prevBySchedule = {};
    B.monthPaychecks(prevKey).forEach(c => { (prevBySchedule[c.schedule.id] = prevBySchedule[c.schedule.id] || []).push(c); });
    const cursor = {};
    const copies = [];
    current.forEach(c => {
      const i = cursor[c.schedule.id] = cursor[c.schedule.id] || 0;
      cursor[c.schedule.id] = i + 1;
      const prevCheck = (prevBySchedule[c.schedule.id] || [])[i];
      if (!prevCheck) return;
      const plan = B.findPaycheckPlan(c.schedule.id, prevCheck.date);
      const allocations = validAllocations(plan && plan.allocations);
      if (Object.keys(allocations).length) copies.push({ check: c, allocations: allocations });
    });
    if (!copies.length) { U.toast('No paycheck plans found for ' + U.monthLabel(prevKey) + '.', 'warn'); return; }
    const hasCurrent = current.some(c => {
      const plan = B.findPaycheckPlan(c.schedule.id, c.date);
      return plan && B.sumAllocations(plan.allocations) !== 0;
    });
    const apply = () => {
      current.forEach(c => {
        const plan = B.findPaycheckPlan(c.schedule.id, c.date);
        if (plan) plan.allocations = {};
      });
      copies.forEach(item => {
        const plan = B.paycheckPlan(item.check.schedule.id, item.check.date);
        plan.allocations = item.allocations;
      });
      MV.store.emit();
      B.render(host);
      U.toast('Copied ' + copies.length + ' paycheck plan' + (copies.length === 1 ? '' : 's') + ' from ' + U.monthLabel(prevKey) + '.', 'good');
    };
    if (!hasCurrent) { apply(); return; }
    U.confirm('Replace this month\'s paycheck plans with the ones from ' + U.monthLabel(prevKey) + '?', { title: 'Copy last month\'s paycheck plans', ok: 'Copy plans' }).then(ok => { if (ok) apply(); });
  }

  /* ================== RENDER ================== */
  B.render = function (host) {
    const d = MV.store.data;
    host.replaceChildren();

    const head = U.el('div', { class: 'spread wrap gap mb' }, [
      U.el('div', { class: 'tabs' }, [
        U.el('button', { class: B.state.mode === 'monthly' ? 'active' : '', text: '📅 Whole month', onclick: () => { B.state.mode = 'monthly'; B.render(host); } }),
        U.el('button', { class: B.state.mode === 'paycheck' ? 'active' : '', text: '💵 By paycheck', onclick: () => { B.state.mode = 'paycheck'; B.render(host); } })
      ]),
      U.el('div', { class: 'row gap wrap' }, [
        U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Print month', title: 'Print the whole-month budget', onclick: () => B.print('monthly') }),
        U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Print paychecks', title: 'Print the by-paycheck budget', onclick: () => B.print('paycheck') }),
        U.el('button', { class: 'icon-btn', html: '‹', title: 'Previous', onclick: () => { B.state.month = U.monthKey(U.addDays(new Date(B.state.month + '-01'), -5)); B.render(host); } }),
        U.el('span', { style: 'font-weight:650', text: U.monthLabel(B.state.month) }),
        U.el('button', { class: 'icon-btn', html: '›', title: 'Next', onclick: () => { const [y, m] = B.state.month.split('-').map(Number); B.state.month = U.monthKey(new Date(y, m, 1)); B.render(host); } })
      ])
    ]);
    host.appendChild(head);

    if (B.state.mode === 'monthly') renderMonthly(host);
    else renderPaycheck(host);
  };

  /* ---------- income source management ---------- */
  B.scheduleModal = function (existing, onSaved) {
    const s = existing || { id: U.uid('sch'), name: '', amount: 0, frequency: 'biweekly', nextDate: U.todayISO(), accountId: '', dates: [], notes: '' };
    const f = U.el('div', {});
    const r1 = U.el('div', { class: 'field-row' });
    r1.appendChild(labelInput('s-name', 'Name (income type)', s.name));
    r1.appendChild(labelInput('s-amount', 'Net amount per occurrence', s.amount));
    f.appendChild(r1);
    const freqSel = U.el('select', { id: 's-freq' });
    M.FREQUENCIES.forEach(o => freqSel.appendChild(U.el('option', { value: o.id, text: o.label })));
    freqSel.value = s.frequency;
    const nextIn = labelInput('s-next', 'Next occurrence date', s.nextDate);
    const r2 = U.el('div', { class: 'field-row' });
    r2.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Frequency' }), freqSel]));
    r2.appendChild(nextIn);
    f.appendChild(r2);
    const acctSel = U.el('select', { id: 's-accountId' });
    MV.store.data.accounts.forEach(a => acctSel.appendChild(U.el('option', { value: a.id, text: a.name })));
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Deposit to account' }), acctSel]));
    if (s.accountId) acctSel.value = s.accountId;
    const customDates = U.el('label', { class: 'field' + (s.frequency === 'custom' ? '' : ' hidden') }, [U.el('span', { text: 'Custom dates (comma separated)' }), U.el('input', { id: 's-dates', value: (s.dates || []).join(', ') })]);
    f.appendChild(customDates);
    freqSel.addEventListener('change', () => { customDates.classList.toggle('hidden', freqSel.value !== 'custom'); if (freqSel.value !== 'custom') s.dates = []; });

    const avgBtn = U.el('button', { type: 'button', class: 'btn btn-sm btn-ghost hidden', style: 'margin-top:-4px', text: '✨ Average recent deposits' });
    f.appendChild(avgBtn);
    const recentDeposits = (acctId) => {
      const cutoff = U.toISO(U.addDays(new Date(), -120));
      return MV.store.data.transactions
        .filter(t => M.txPortionAmount(MV.store.data, t, acctId) > 0 && !t.transferAccountId && t.date >= cutoff)
        .sort((a, b) => a.date < b.date ? -1 : 1);
    };
    const refreshAvg = () => {
      const deps = recentDeposits(acctSel.value);
      avgBtn.classList.toggle('hidden', deps.length < 4);
      if (deps.length >= 4) avgBtn.textContent = '✨ Average ' + deps.length + ' recent deposits';
    };
    avgBtn.addEventListener('click', () => {
      const deps = recentDeposits(acctSel.value);
      if (deps.length < 4) return;
      const avg = U.round2(deps.reduce((sum, t) => sum + M.txPortionAmount(MV.store.data, t, acctSel.value), 0) / deps.length);
      U.$('#s-amount', f).value = avg.toFixed(2);
      U.toast('Averaged ' + deps.length + ' deposits → ' + U.fmtMoney(avg), 'good');
    });
    acctSel.addEventListener('change', refreshAvg);
    refreshAvg();

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: existing ? 'Edit income source' : 'Add income source', body: f, footer: foot });
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Save', onclick: () => {
      const d = MV.store.data;
      const name = U.$('#s-name', f).value, amount = U.num(U.$('#s-amount', f).value), freq = U.$('#s-freq', f).value, next = U.$('#s-next', f).value;
      if (!name) { U.toast('Name is required', 'bad'); return; }
      s.name = name; s.amount = amount; s.frequency = freq; s.nextDate = next;
      s.accountId = acctSel.value || (d.accounts[0] && d.accounts[0].id);
      if (freq === 'custom') s.dates = (U.$('#s-dates', f).value || '').split(',').map(x => x.trim()).filter(Boolean);
      if (!existing) d.schedules.push(s);
      MV.store.emit();
      api.close();
      if (onSaved) onSaved();
    } }));
  };

  /* ---------- MONTHLY VIEW ---------- */
  function renderMonthly(host) {
    const d = MV.store.data;
    const budget = B.monthlyBudget(B.state.month);
    const act = M.monthTotals(d, B.state.month);
    const incomeInfo = B.monthIncome(B.state.month);
    const sources = B.paycheckSources(B.state.month);

    const cards = U.el('div', { class: 'grid cols-3 mb' }, [
      summaryStat('Income this month', U.fmtMoney(act.income), 'good', incomeInfo.count ? incomeInfo.count + ' paychecks (' + U.fmtMoney(incomeInfo.total) + ' scheduled)' : 'No income scheduled'),
      summaryStat('Spent this month', U.fmtMoney(act.expense), 'bad', 'Across all accounts'),
      summaryStat('Net this month', U.fmtMoney(act.net), act.net >= 0 ? 'good' : 'bad', 'Income − spending')
    ]);
    host.appendChild(cards);

    const leaves = pavedCategories();
    const billDueByCat = {};
    M.monthBills(d, B.state.month).forEach(o => { if (o.bill.categoryId) { (billDueByCat[o.bill.categoryId] = billDueByCat[o.bill.categoryId] || []).push(o.date); } });
    const wrap = U.el('div', { class: 'table-wrap' });
    let tblTotalPlanned = 0, tblTotalActual = 0;
    const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, [th('Category'), th('Paycheck'), th('Planned'), th('Spent'), th('Remaining'), th('')])));
    const tbody = U.el('tbody', {});
    function addLeaf(cat, indent) {
      const planned = U.num(budget.allocations[cat.id]);
      const spent = M.categorySpend(d, cat.id, M.monthRange(B.state.month).from, M.monthRange(B.state.month).to);
      tblTotalPlanned += planned; tblTotalActual += spent;
      const remaining = planned - spent;
      const pct = planned > 0 ? U.clamp(spent / planned * 100, 0, 120) : 0;
      const dueDates = billDueByCat[cat.id] || [];
      const catCell = U.el('span', { html: '<span class="dot" style="background:' + U.escapeHtml(cat.color || '#999') + '"></span> ' + U.escapeHtml(cat.name) });
      if (indent) catCell.style.paddingLeft = '16px';
      if (dueDates.length) catCell.appendChild(U.el('span', { class: 'chip expense', style: 'margin-left:8px', text: 'due ' + dueDates.map(dt => U.fmtDate(dt)).join(', ') }));
      tbody.appendChild(U.el('tr', {}, [
        td(catCell),
        td(paycheckSourceCell(sources[cat.id] || [])),
        td(U.el('input', { class: 'plan-input mono', type: 'number', step: '0.01', value: planned || '', style: 'width:110px', 'data-cat': cat.id, onclick: e => e.stopPropagation() })),
        td(U.el('span', { class: 'amount ' + (spent > planned ? 'bad' : ''), text: U.fmtMoney(spent) })),
        td(U.el('div', { style: 'width:90px' }, [U.el('span', { class: 'mono ' + (remaining < 0 ? 'danger' : 'good'), text: U.fmtMoney(remaining) }), U.el('div', { class: 'bar mt' }, [U.el('i', { class: spent > planned ? 'over' : '', style: 'width:' + pct + '%' })])])),
        td('')
      ]));
    }
    const tops = d.categories.filter(c => c.type === 'expense' && !c.parentId);
    tops.forEach(top => {
      const children = d.categories.filter(c => c.parentId === top.id);
      if (children.length) {
        const pcell = U.el('span', { html: '<span class="dot" style="background:' + U.escapeHtml(top.color || '#999') + '"></span> <b>' + U.escapeHtml(top.name) + '</b>' });
        tbody.appendChild(U.el('tr', {}, [td(pcell), td(''), td(''), td(''), td(''), td('')]));
        children.forEach(c => addLeaf(c, true));
      } else {
        addLeaf(top, false);
      }
    });
    tbl.appendChild(tbody);
    tbl.appendChild(U.el('tfoot', {}, U.el('tr', { style: 'font-weight:700' }, [
      td(U.el('b', { text: 'Total' })), td(''), td(U.el('span', { class: 'mono', text: U.fmtMoney(tblTotalPlanned) })),
      td(U.el('span', { class: 'mono', text: U.fmtMoney(tblTotalActual) })),
      td(U.el('span', { class: 'mono ' + (tblTotalPlanned - tblTotalActual < 0 ? 'danger' : 'good'), text: U.fmtMoney(tblTotalPlanned - tblTotalActual) })), td('')
    ])));
    U.$$('.plan-input', tbody).forEach(input => {
      input.addEventListener('change', () => {
        const v = U.num(input.value);
        if (v === 0) delete budget.allocations[input.dataset.cat];
        else budget.allocations[input.dataset.cat] = v;
        MV.store.emit(); B.render(host);
      });
    });
    wrap.appendChild(tbl);
    host.appendChild(U.el('div', { class: 'section-title' }, [
      U.el('h3', { text: 'Monthly budget plan' }),
      U.el('div', { class: 'row gap wrap' }, [
        U.el('span', { class: 'fine muted', text: 'Enter planned amounts per category · the Paycheck column shows where each category is assigned' }),
        U.el('button', { class: 'btn btn-sm btn-ghost copy-monthly-btn', text: 'Copy last month', title: 'Copy last month\'s monthly budget into this month', onclick: () => copyMonthlyBudget(host) })
      ])
    ]));
    host.appendChild(wrap);
    if (!leaves.length) host.appendChild(U.el('div', { class: 'card empty', text: 'No budget categories. Add expense categories in your Categories view.' }));

    const bills = M.monthBills(d, B.state.month);
    host.appendChild(U.el('div', { class: 'section-title' }, [
      U.el('h3', { text: 'Bills & due dates' }),
      U.el('button', { class: 'btn btn-sm btn-ghost', text: '+ Add bill', onclick: () => MV.views.billModal(null) })
    ]));
    if (!bills.length) host.appendChild(U.el('div', { class: 'card empty', text: 'No bills scheduled this month. Use + Add bill to schedule one.' }));
    else {
      const bwrap = U.el('div', { class: 'table-wrap' });
      const btb = U.el('tbody', {});
      let bt = 0;
      bills.forEach(o => {
        bt += o.amount;
        const cat = o.bill.categoryId ? M.category(d, o.bill.categoryId) : null;
        btb.appendChild(U.el('tr', {}, [
          td(U.el('span', { class: 'mono', text: U.fmtDate(o.date) })),
          td(U.el('span', { text: o.bill.name })),
          td(U.el('span', { class: 'muted', text: cat ? cat.name : '—' })),
          td(U.el('span', { class: 'amount neg mono', text: U.fmtMoney(-Math.abs(o.amount)) }))
        ]));
      });
      const btbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, [th('Due date'), th('Bill'), th('Category'), th('Amount')])));
      btbl.appendChild(btb);
      btbl.appendChild(U.el('tfoot', {}, U.el('tr', { style: 'font-weight:700' }, [td(U.el('b', { text: 'Total due' })), td(''), td(''), td(U.el('span', { class: 'mono', text: U.fmtMoney(-Math.abs(bt)) }))])));
      bwrap.appendChild(btbl);
      host.appendChild(bwrap);
    }
  }

  function paycheckSourceCell(srcs) {
    const wrap = U.el('div', { class: 'row wrap', style: 'gap:4px;max-width:280px;white-space:normal' });
    if (!srcs.length) {
      wrap.appendChild(U.el('span', { class: 'fine muted', text: 'Unassigned' }));
      return wrap;
    }
    srcs.forEach(s => {
      wrap.appendChild(U.el('span', {
        class: 'chip',
        style: 'font-size:11px;padding:2px 8px',
        title: U.fmtMoney(s.amount) + ' from ' + s.scheduleName + ' on ' + U.fmtDate(s.date),
        text: U.fmtDate(s.date) + ' · ' + s.scheduleName
      }));
    });
    return wrap;
  }

  /* ---------- PAYCHECK VIEW ---------- */
  function renderPaycheck(host) {
    const d = MV.store.data;
    if (!d.schedules.length) {
      host.appendChild(U.el('div', { class: 'card empty' }, [
        U.el('p', { text: 'No income sources defined yet.' }),
        U.el('button', { class: 'btn btn-primary mt', text: '+ Add income source', onclick: () => B.scheduleModal() })
      ]));
      return;
    }

    const checks = B.monthPaychecks(B.state.month);
    const monthly = B.monthlyBudget(B.state.month);
    const assigned = B.assignedByCategory(B.state.month);
    const totalScheduled = checks.reduce((s, c) => s + c.amount, 0);
    const totalPlanned = U.round2(Object.keys(assigned).reduce((s, k) => s + assigned[k], 0));
    const cards = U.el('div', { class: 'grid cols-3 mb' }, [
      summaryStat('Paychecks this month', U.fmtMoney(totalScheduled), 'good', checks.length + ' paychecks in ' + U.monthLabel(B.state.month)),
      summaryStat('Allocated', U.fmtMoney(totalPlanned), 'warn', 'By paycheck plans'),
      summaryStat('Unallocated', U.fmtMoney(totalScheduled - totalPlanned), totalScheduled - totalPlanned >= 0 ? 'muted' : 'bad', 'Money not yet assigned')
    ]);
    host.appendChild(cards);

    if (!checks.length) {
      host.appendChild(U.el('div', { class: 'card empty', text: 'No paychecks in this month. Adjust the pay frequency or month.' }));
      host.appendChild(U.el('div', { class: 'row gap mt' }, [
        U.el('button', { class: 'btn btn-primary btn-sm', text: '+ Add income source', onclick: () => B.scheduleModal() })
      ]));
      return;
    }

    const list = U.el('div', { class: 'col gap' });
    d.schedules.forEach(s => {
      const occ = checks.filter(c => c.schedule.id === s.id);
      if (!occ.length) return;
      const box = U.el('div', { class: 'card' });
      box.appendChild(U.el('div', { class: 'spread wrap gap mb' }, [
        U.el('div', { class: 'row gap' }, [
          U.el('span', { class: 'dot', style: 'background:' + U.colorFromString(s.name) }),
          U.el('h3', { text: s.name }),
          U.el('span', { class: 'chip income', text: U.fmtMoney(s.amount) + '/paycheck' })
        ]),
        U.el('div', { class: 'row gap' }, [
          U.el('button', { class: 'btn btn-sm btn-primary add-category-btn', text: '+ Add category', title: 'Add a whole-month category to a paycheck', onclick: () => addCategoryModal(occ[0], host) }),
          U.el('button', { class: 'btn btn-sm btn-ghost', text: 'Edit income', onclick: () => B.scheduleModal(s) })
        ])
      ]));
      occ.forEach(c => box.appendChild(paycheckPlanBlock(c, monthly, assigned, host)));
      list.appendChild(box);
    });
    host.appendChild(U.el('div', { class: 'section-title' }, [
      U.el('h3', { text: 'Paycheck plans — ' + U.monthLabel(B.state.month) }),
      U.el('div', { class: 'row gap' }, [
        U.el('button', { class: 'btn btn-sm btn-ghost copy-paychecks-btn', text: 'Copy last month', title: 'Copy last month\'s paycheck plans into this month', onclick: () => copyPaycheckPlans(host) }),
        U.el('button', { class: 'btn btn-sm', text: 'Auto-split monthly plan', title: 'Spread each whole-month category evenly across all paychecks', onclick: () => autoSplitAll(host) }),
        U.el('button', { class: 'btn btn-sm btn-ghost', text: '+ Add income source', onclick: () => B.scheduleModal() })
      ])
    ]));
    host.appendChild(list);

    const roll = U.el('div', { class: 'card mt' });
    roll.appendChild(U.el('h3', { class: 'mb', text: 'Whole-month roll-up of paycheck plan' }));
    const leaves = pavedCategories();
    const wrap = U.el('div', { class: 'table-wrap' });
    const rows = [['Category', 'Planned this month', 'Actual spent', 'Remaining']];
    let tp = 0, ta = 0;
    leaves.forEach(cat => {
      const planned = assigned[cat.id] || 0; const spent = M.categorySpend(d, cat.id, M.monthRange(B.state.month).from, M.monthRange(B.state.month).to);
      tp += planned; ta += spent;
      rows.push([cat.name, U.fmtMoney(planned), U.fmtMoney(spent), U.fmtMoney(planned - spent)]);
    });
    const tbl = U.el('table', {}, U.el('thead', {}, U.el('tr', {}, rows[0].map(h => th(h)))), U.el('tbody', {}, rows.slice(1).map(r => U.el('tr', {}, r.map((v, i) => td(i === 0 ? U.el('span', { text: v }) : U.el('span', { class: 'mono', text: v })))))));
    wrap.appendChild(tbl);
    roll.appendChild(wrap);
    roll.appendChild(U.el('div', { class: 'row spread' }, [
      U.el('span', { text: 'Total' }),
      U.el('span', { class: 'mono', style: 'font-weight:700', text: U.fmtMoney(tp) + ' planned · ' + U.fmtMoney(ta) + ' spent · ' + U.fmtMoney(tp - ta) + ' remaining' })
    ]));
    host.appendChild(roll);
  }

  function paycheckPlanBlock(c, monthly, assigned, host) {
    const p = B.paycheckPlan(c.schedule.id, c.date);
    const allocated = B.sumAllocations(p.allocations);
    const left = U.round2(c.amount - allocated);
    const pct = U.clamp((allocated / (c.amount || 1)) * 100, 0, 105);
    const block = U.el('div', { class: 'paycheck-plan' });
    block.appendChild(U.el('div', { class: 'paycheck-plan-head' }, [
      U.el('div', { class: 'row gap wrap' }, [
        U.el('div', {}, [
          U.el('div', { style: 'font-weight:700', text: U.fmtDate(c.date) }),
          U.el('div', { class: 'fine muted', text: U.fmtMoney(c.amount) + ' paycheck' })
        ]),
        U.el('span', { class: 'chip ' + (left < 0 ? 'expense' : (left === 0 ? 'income' : '')), text: left < 0 ? U.fmtMoney(-left) + ' over' : U.fmtMoney(left) + ' unassigned' }),
        U.el('div', { class: 'bar', style: 'width:140px' }, [U.el('i', { style: 'width:' + pct + '%', class: allocated > c.amount ? 'over' : '' })])
      ]),
      U.el('span', { class: 'fine muted', text: U.fmtMoney(allocated) + ' planned' })
    ]));

    const entries = Object.keys(p.allocations).filter(k => U.num(p.allocations[k]) !== 0)
      .map(k => ({ id: k, cat: M.category(MV.store.data, k) }))
      .filter(x => x.cat)
      .sort((a, b) => a.cat.name.localeCompare(b.cat.name));

    if (!entries.length) {
      block.appendChild(U.el('div', { class: 'fine muted paycheck-plan-empty', text: 'No categories assigned to this paycheck yet. Use “+ Add category” to pull one in from the whole-month plan.' }));
      return block;
    }

    const wrap = U.el('div', { class: 'table-wrap paycheck-plan-table-wrap' });
    const tbl = U.el('table', { class: 'paycheck-plan-table' }, U.el('thead', {}, U.el('tr', {}, [
      th('Category'), th('Monthly plan'), th('On this paycheck'), th('')
    ])));
    const tb = U.el('tbody', {});
    entries.forEach(entry => {
      const cat = entry.cat;
      const monthAmt = U.num(monthly.allocations[cat.id]);
      const monthAssigned = assigned[cat.id] || 0;
      const over = monthAmt > 0 && monthAssigned > monthAmt;
      const catCell = U.el('div', { class: 'row gap' }, [
        U.el('span', { class: 'dot', style: 'background:' + U.escapeHtml(cat.color || '#999') }),
        U.el('div', {}, [
          U.el('span', { text: cat.name }),
          U.el('div', { class: 'fine ' + (over ? 'danger' : 'muted'), text: U.fmtMoney(monthAssigned) + (monthAmt > 0 ? ' of ' + U.fmtMoney(monthAmt) + ' assigned' : ' assigned this month') })
        ])
      ]);
      const input = U.el('input', { class: 'plan-input mono', type: 'number', step: '0.01', value: U.num(p.allocations[cat.id]) || '', style: 'width:110px', 'data-cat': cat.id });
      input.addEventListener('change', () => {
        const v = U.num(input.value);
        if (v === 0) delete p.allocations[cat.id];
        else p.allocations[cat.id] = v;
        MV.store.emit(); B.render(host);
      });
      tb.appendChild(U.el('tr', {}, [
        td(catCell),
        td(U.el('span', { class: 'mono ' + (monthAmt <= 0 ? 'muted' : ''), text: monthAmt > 0 ? U.fmtMoney(monthAmt) : 'Not set' })),
        td(input),
        td(U.el('button', { class: 'icon-btn', html: '×', title: 'Remove from this paycheck', onclick: () => { delete p.allocations[cat.id]; MV.store.emit(); B.render(host); } }))
      ]));
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    block.appendChild(wrap);
    return block;
  }

  /* ---------- add-category-to-paycheck modal ---------- */
  function addCategoryModal(occurrence, host) {
    const d = MV.store.data;
    const leaves = pavedCategories();
    if (!leaves.length) { U.toast('No budget categories available. Add expense categories in Categories.', 'warn'); return; }
    const checks = B.monthPaychecks(B.state.month);
    if (!checks.length) { U.toast('No paychecks in this month.', 'warn'); return; }
    const monthly = B.monthlyBudget(B.state.month);
    const assigned = B.assignedByCategory(B.state.month);

    const f = U.el('div', {});

    const catSel = U.el('select', { id: 'bpp-cat' });
    leaves.forEach(cat => {
      const amt = U.num(monthly.allocations[cat.id]);
      catSel.appendChild(U.el('option', { value: cat.id, text: cat.name + (amt > 0 ? ' — ' + U.fmtMoney(amt) + ' planned' : ' — no monthly plan') }));
    });
    const firstWithPlan = leaves.find(c => U.num(monthly.allocations[c.id]) > 0);
    if (firstWithPlan) catSel.value = firstWithPlan.id;
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Category from your whole-month plan' }), catSel]));

    const monthHint = U.el('p', { class: 'fine muted', style: 'margin:-4px 0 10px' });
    f.appendChild(monthHint);

    const totalInput = U.el('input', { id: 'bpp-total', type: 'number', step: '0.01', min: '0', style: 'max-width:180px' });
    f.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Total amount to allocate' }), totalInput]));

    const assignRadio = U.el('input', { type: 'radio', name: 'bpp-mode', value: 'assign', checked: true });
    const splitRadio = U.el('input', { type: 'radio', name: 'bpp-mode', value: 'split' });
    const modeRow = U.el('div', { class: 'row wrap gap', style: 'margin:2px 0 12px' }, [
      U.el('label', { class: 'check' }, [assignRadio, U.el('span', { text: 'Assign to one paycheck' })]),
      U.el('label', { class: 'check' }, [splitRadio, U.el('span', { text: 'Split across paychecks' })])
    ]);
    f.appendChild(modeRow);

    const assignBox = U.el('div', {});
    const targetSel = U.el('select', { id: 'bpp-target' });
    checks.forEach(c => {
      targetSel.appendChild(U.el('option', { value: B.planKey(c.schedule.id, c.date), text: U.fmtDate(c.date) + ' · ' + c.schedule.name + ' · ' + U.fmtMoney(c.amount) }));
    });
    targetSel.value = B.planKey(occurrence.schedule.id, occurrence.date);
    if (!targetSel.value) targetSel.selectedIndex = 0;
    assignBox.appendChild(U.el('label', { class: 'field' }, [U.el('span', { text: 'Paycheck' }), targetSel]));
    f.appendChild(assignBox);

    const splitBox = U.el('div', { class: 'hidden' });
    const splitList = U.el('div', { class: 'col gap' });
    const splitRows = checks.map(c => {
      const cb = U.el('input', { type: 'checkbox', checked: true });
      const amtIn = U.el('input', { type: 'number', step: '0.01', min: '0', style: 'max-width:120px' });
      const row = U.el('label', { class: 'row gap bpp-split-row', style: 'justify-content:space-between;padding:6px 8px;border:1px solid var(--border);border-radius:9px' }, [
        U.el('span', { class: 'row gap' }, [cb, U.el('span', { text: U.fmtDate(c.date) + ' · ' + c.schedule.name })]),
        U.el('span', { class: 'row gap' }, [U.el('span', { class: 'fine muted', text: U.fmtMoney(c.amount) }), amtIn])
      ]);
      splitList.appendChild(row);
      const entry = { check: c, cb: cb, amt: amtIn, row: row };
      cb.addEventListener('change', () => { entry.row.classList.toggle('muted', !cb.checked); if (autoEven) splitEvenly(); else updatePreview(); });
      amtIn.addEventListener('input', () => { autoEven = false; updatePreview(); });
      return entry;
    });
    splitBox.appendChild(U.el('p', { class: 'fine muted', text: 'Choose the paychecks to spread this category across. Amounts start evenly; edit any amount to customize.' }));
    splitBox.appendChild(splitList);
    const evenBtn = U.el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Split evenly', onclick: () => { autoEven = true; splitEvenly(); } });
    const preview = U.el('span', { class: 'fine muted' });
    splitBox.appendChild(U.el('div', { class: 'row gap mt' }, [evenBtn, preview]));
    f.appendChild(splitBox);

    let autoEven = true;

    function catMonthlyAmount() { return U.round2(U.num(monthly.allocations[catSel.value])); }
    function totalAmount() { return U.round2(U.num(totalInput.value)); }
    function updateMonthHint() {
      const amt = catMonthlyAmount();
      const used = assigned[catSel.value] || 0;
      monthHint.textContent = amt > 0
        ? 'Whole-month plan: ' + U.fmtMoney(amt) + ' · already assigned to paychecks: ' + U.fmtMoney(used)
        : 'No whole-month amount set for this category yet. Enter the total you want to assign or split.';
    }
    function selectedRows() { return splitRows.filter(r => r.cb.checked); }
    function splitEvenly() {
      const rows = selectedRows();
      const total = totalAmount();
      if (!rows.length || !(total > 0)) { rows.forEach(r => { r.amt.value = ''; }); updatePreview(); return; }
      let remaining = total;
      rows.forEach((r, i) => {
        const share = i === rows.length - 1 ? remaining : U.round2(Math.floor((total / rows.length) * 100) / 100);
        r.amt.value = share.toFixed(2);
        remaining = U.round2(remaining - share);
      });
      updatePreview();
    }
    function updatePreview() {
      const rows = selectedRows();
      const sum = U.round2(rows.reduce((s, r) => s + U.num(r.amt.value), 0));
      preview.textContent = rows.length + ' paycheck' + (rows.length === 1 ? '' : 's') + ' · ' + U.fmtMoney(sum) + ' allocated';
      preview.className = 'fine ' + (Math.abs(sum - totalAmount()) > 0.005 && totalAmount() > 0 ? 'danger' : 'muted');
    }
    function setMode() {
      const split = splitRadio.checked;
      assignBox.classList.toggle('hidden', split);
      splitBox.classList.toggle('hidden', !split);
      if (split && autoEven) splitEvenly();
    }
    function loadMonthlyAmount() {
      const amt = catMonthlyAmount();
      totalInput.value = amt > 0 ? amt.toFixed(2) : '';
      updateMonthHint();
      autoEven = true;
      if (splitRadio.checked) splitEvenly();
      else updatePreview();
    }
    catSel.addEventListener('change', loadMonthlyAmount);
    totalInput.addEventListener('input', () => { autoEven = true; if (splitRadio.checked) splitEvenly(); updatePreview(); });
    assignRadio.addEventListener('change', setMode);
    splitRadio.addEventListener('change', setMode);
    loadMonthlyAmount();

    const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
    const api = U.modal({ title: 'Add category to paycheck', body: f, footer: foot, wide: true });
    foot.appendChild(U.el('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: () => api.close() }));
    foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Add to plan', onclick: () => {
      const catId = catSel.value;
      const total = totalAmount();
      if (!(total > 0)) { U.toast('Enter an amount greater than zero', 'bad'); return; }
      if (assignRadio.checked) {
        const key = targetSel.value || B.planKey(occurrence.schedule.id, occurrence.date);
        const check = checks.find(c => B.planKey(c.schedule.id, c.date) === key);
        if (!check) { U.toast('Choose a paycheck', 'bad'); return; }
        const p = B.paycheckPlan(check.schedule.id, check.date);
        p.allocations[catId] = total;
      } else {
        const rows = selectedRows();
        if (!rows.length) { U.toast('Select at least one paycheck', 'bad'); return; }
        const sum = U.round2(rows.reduce((s, r) => s + U.num(r.amt.value), 0));
        if (!(sum > 0)) { U.toast('Enter amounts for the selected paychecks', 'bad'); return; }
        rows.forEach(r => {
          const amt = U.round2(U.num(r.amt.value));
          const p = B.paycheckPlan(r.check.schedule.id, r.check.date);
          if (amt > 0) p.allocations[catId] = amt;
          else delete p.allocations[catId];
        });
      }
      MV.store.emit();
      api.close();
      if (host) B.render(host);
      U.toast('Category added to paycheck plan', 'good');
    } }));
  }

  function autoSplitAll(host) {
    const d = MV.store.data;
    const checks = B.monthPaychecks(B.state.month);
    if (!checks.length) { U.toast('No paychecks in this month.', 'warn'); return; }
    const monthly = B.monthlyBudget(B.state.month);
    const cats = Object.keys(monthly.allocations).filter(k => U.num(monthly.allocations[k]) > 0 && M.category(d, k));
    if (!cats.length) { U.toast('Set planned amounts in the whole-month budget first.', 'warn'); return; }
    U.confirm('Spread each whole-month category evenly across all ' + checks.length + ' paychecks? Existing paycheck allocations for these categories will be replaced.', { title: 'Auto-split monthly plan' }).then(ok => {
      if (!ok) return;
      cats.forEach(catId => {
        const total = U.num(monthly.allocations[catId]);
        let remaining = U.round2(total);
        checks.forEach((c, i) => {
          const p = B.paycheckPlan(c.schedule.id, c.date);
          const share = i === checks.length - 1 ? remaining : U.round2(Math.floor((total / checks.length) * 100) / 100);
          p.allocations[catId] = share;
          remaining = U.round2(remaining - share);
        });
      });
      MV.store.emit();
      if (host) B.render(host);
      U.toast('Monthly plan split across paychecks', 'good');
    });
  }

  /* ---------- printing ---------- */
  B.print = function (mode) {
    const root = ensurePrintRoot();
    root.innerHTML = mode === 'paycheck' ? buildPaycheckPrint() : buildMonthlyPrint();
    document.body.classList.add('printing');
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing');
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      try { window.print(); } catch (e) { console.error(e); cleanup(); }
    }, 80);
    setTimeout(cleanup, 60000);
  };

  function ensurePrintRoot() {
    let root = document.getElementById('print-root');
    if (!root) {
      root = U.el('div', { id: 'print-root' });
      document.body.appendChild(root);
    }
    return root;
  }

  function buildMonthlyPrint() {
    const d = MV.store.data;
    const monthKey = B.state.month;
    const budget = B.monthlyBudget(monthKey);
    const act = M.monthTotals(d, monthKey);
    const income = B.monthIncome(monthKey);
    const sources = B.paycheckSources(monthKey);
    const plannedTotal = U.round2(Object.keys(budget.allocations || {}).reduce((s, k) => s + U.num(budget.allocations[k]), 0));
    const summary = printSummary([
      ['Income this month', U.fmtMoney(act.income), income.count + ' scheduled paychecks'],
      ['Planned', U.fmtMoney(plannedTotal), 'Across budget categories'],
      ['Spent', U.fmtMoney(act.expense), 'Actual transactions'],
      ['Net', U.fmtMoney(act.net), 'Income − spending']
    ]);
    let body = summary;
    body += '<table><thead><tr><th>Category</th><th>Paycheck source</th><th class="num">Planned</th><th class="num">Spent</th><th class="num">Remaining</th></tr></thead><tbody>';
    let tp = 0, ta = 0;
    const tops = d.categories.filter(c => c.type === 'expense' && !c.parentId);
    tops.forEach(top => {
      const children = d.categories.filter(c => c.parentId === top.id);
      if (children.length) {
        body += '<tr class="group"><td colspan="5"><strong>' + U.escapeHtml(top.name) + '</strong></td></tr>';
        children.forEach(child => {
          const planned = U.num(budget.allocations[child.id]);
          const spent = M.categorySpend(d, child.id, M.monthRange(monthKey).from, M.monthRange(monthKey).to);
          tp += planned; ta += spent;
          body += printBudgetRow(child, sources[child.id] || [], planned, spent, true);
        });
      } else {
        const planned = U.num(budget.allocations[top.id]);
        const spent = M.categorySpend(d, top.id, M.monthRange(monthKey).from, M.monthRange(monthKey).to);
        tp += planned; ta += spent;
        body += printBudgetRow(top, sources[top.id] || [], planned, spent, false);
      }
    });
    body += '</tbody><tfoot><tr><td>Total</td><td></td><td class="num">' + U.fmtMoney(tp) + '</td><td class="num">' + U.fmtMoney(ta) + '</td><td class="num">' + U.fmtMoney(tp - ta) + '</td></tr></tfoot></table>';
    return printDoc('Whole-month budget', U.monthLabel(monthKey), body);
  }

  function printBudgetRow(cat, srcs, planned, spent, indent) {
    const source = srcs.length
      ? srcs.map(s => U.fmtDate(s.date) + ' · ' + s.scheduleName + ' (' + U.fmtMoney(s.amount) + ')').join('<br>')
      : 'Unassigned';
    return '<tr><td' + (indent ? ' class="indent"' : '') + '>' + U.escapeHtml(cat.name) + '</td><td class="source">' + U.escapeHtml(source).replace(/&lt;br&gt;/g, '<br>') + '</td><td class="num">' + U.fmtMoney(planned) + '</td><td class="num">' + U.fmtMoney(spent) + '</td><td class="num">' + U.fmtMoney(planned - spent) + '</td></tr>';
  }

  function buildPaycheckPrint() {
    const d = MV.store.data;
    const monthKey = B.state.month;
    const checks = B.monthPaychecks(monthKey);
    const assigned = B.assignedByCategory(monthKey);
    const totalScheduled = checks.reduce((s, c) => s + c.amount, 0);
    const totalPlanned = U.round2(Object.keys(assigned).reduce((s, k) => s + assigned[k], 0));
    let body = printSummary([
      ['Paychecks', U.fmtMoney(totalScheduled), checks.length + ' in ' + U.monthLabel(monthKey)],
      ['Allocated', U.fmtMoney(totalPlanned), 'By paycheck'],
      ['Unallocated', U.fmtMoney(totalScheduled - totalPlanned), 'Not yet assigned']
    ]);
    if (!checks.length) body += '<p class="print-empty">No paychecks scheduled this month.</p>';
    checks.forEach(c => {
      const p = B.findPaycheckPlan(c.schedule.id, c.date);
      const alloc = p ? p.allocations : {};
      const entries = Object.keys(alloc).filter(k => U.num(alloc[k]) !== 0).map(k => ({ id: k, cat: M.category(d, k) })).filter(x => x.cat);
      const allocated = B.sumAllocations(alloc);
      body += '<div class="print-paycheck"><h2>' + U.escapeHtml(U.fmtDate(c.date) + ' · ' + c.schedule.name) + ' — ' + U.fmtMoney(c.amount) + '</h2>';
      body += '<div class="print-meta">' + U.fmtMoney(allocated) + ' planned · ' + U.fmtMoney(c.amount - allocated) + ' unassigned</div>';
      if (!entries.length) {
        body += '<p class="print-empty">No categories assigned.</p>';
      } else {
        body += '<table><thead><tr><th>Category</th><th class="num">Planned</th></tr></thead><tbody>';
        entries.sort((a, b) => a.cat.name.localeCompare(b.cat.name)).forEach(e => {
          body += '<tr><td>' + U.escapeHtml(e.cat.name) + '</td><td class="num">' + U.fmtMoney(U.num(alloc[e.id])) + '</td></tr>';
        });
        body += '</tbody><tfoot><tr><td>Total</td><td class="num">' + U.fmtMoney(allocated) + '</td></tr></tfoot></table>';
      }
      body += '</div>';
    });
    body += '<h2>Whole-month roll-up</h2><table><thead><tr><th>Category</th><th class="num">Planned</th><th class="num">Spent</th><th class="num">Remaining</th></tr></thead><tbody>';
    let tp = 0, ta = 0;
    pavedCategories().forEach(cat => {
      const planned = assigned[cat.id] || 0;
      const spent = M.categorySpend(d, cat.id, M.monthRange(monthKey).from, M.monthRange(monthKey).to);
      tp += planned; ta += spent;
      body += '<tr><td>' + U.escapeHtml(cat.name) + '</td><td class="num">' + U.fmtMoney(planned) + '</td><td class="num">' + U.fmtMoney(spent) + '</td><td class="num">' + U.fmtMoney(planned - spent) + '</td></tr>';
    });
    body += '</tbody><tfoot><tr><td>Total</td><td class="num">' + U.fmtMoney(tp) + '</td><td class="num">' + U.fmtMoney(ta) + '</td><td class="num">' + U.fmtMoney(tp - ta) + '</td></tr></tfoot></table>';
    return printDoc('By-paycheck budget', U.monthLabel(monthKey), body);
  }

  function printSummary(items) {
    return '<div class="print-summary">' + items.map(i => '<div class="item"><div class="k">' + U.escapeHtml(i[0]) + '</div><div class="v">' + U.escapeHtml(i[1]) + '</div><div class="s">' + U.escapeHtml(i[2] || '') + '</div></div>').join('') + '</div>';
  }

  function printDoc(title, subtitle, body) {
    const vault = (MV.store.data && MV.store.data.meta && MV.store.data.meta.name) || 'MoneyVault';
    return '<div class="print-doc"><header><div class="print-brand">MoneyVault</div><h1>' + U.escapeHtml(title) + '</h1><div class="print-sub">' + U.escapeHtml(vault) + ' · ' + U.escapeHtml(subtitle) + '</div></header>' + body + '<footer>Printed ' + U.escapeHtml(new Date().toLocaleString()) + '</footer></div>';
  }

  /* ---------- shared bits ---------- */
  function pavedCategories() {
    return B.expenseLeaves();
  }
  function summaryStat(label, value, tone, sub) {
    return U.el('div', { class: 'card stat' }, [U.el('div', { class: 'label', text: label }), U.el('div', { class: 'value ' + (tone === 'muted' ? '' : tone || ''), text: value }), U.el('div', { class: 'sub', text: sub })]);
  }
  function th(t) { return U.el('th', { text: t }); }
  function td(content) { const c = U.el('td', {}); if (content) c.appendChild(typeof content === 'string' ? document.createTextNode(content) : content); return c; }
  function labelInput(id, label, val) { return U.el('label', { class: 'field' }, [U.el('span', { text: label }), U.el('input', { id: id, value: val })]); }
})(window);
