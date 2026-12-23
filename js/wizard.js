/* ============================================================
   wizard.js — first-run setup wizard
   Steps: welcome → accounts → categories → income → budget → done
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const W = MV.wizard = {};

  const STEPS = [
    { id: 'welcome', title: 'Welcome to MoneyVault', short: 'Start' },
    { id: 'accounts', title: 'Add your accounts', short: 'Accounts' },
    { id: 'categories', title: 'Categories', short: 'Categories' },
    { id: 'income', title: 'How often do you get paid?', short: 'Income' },
    { id: 'budget', title: 'How do you like to budget?', short: 'Budget' },
    { id: 'done', title: 'You are all set', short: 'Done' }
  ];

  W.show = function (data, opts) {
    opts = opts || {};
    const host = document.getElementById('wizard');
    host.classList.remove('hidden');
    let step = 0;
    const draft = { accounts: [], categories: [], schedules: [] };
    const cur = (data) => U.deepClone(MV.store.data || MV.model.defaultData());

    const render = async () => {
      const s = STEPS[step];
      const body = U.el('div', { class: 'wizard-card' });
      const head = U.el('div', { class: 'wizard-head' }, [
        U.el('div', { class: 'spread' }, [
          U.el('h2', { text: s.title }),
          U.el('span', { class: 'chip', text: (step + 1) + ' / ' + STEPS.length })
        ]),
        bar()
      ]);
      const content = U.el('div', { class: 'wizard-body' });
      await renderStep(s.id, content);
      body.appendChild(head); body.appendChild(content);
      body.appendChild(footer(s.id));
      host.replaceChildren(body);
    };

    function bar() {
      const wrap = U.el('div', { class: 'steps' });
      STEPS.forEach((st, i) => wrap.appendChild(U.el('div', { class: 's ' + (i < step ? 'done' : i === step ? 'active' : '') })));
      return wrap;
    }
    function footer(id) {
      const f = U.el('div', { class: 'wizard-foot' });
      if (step > 0) f.appendChild(U.el('button', { class: 'btn btn-ghost', text: '← Back', onclick: () => { step--; render(); } }));
      f.appendChild(U.el('div', { class: 'grow' }));
      if (step < STEPS.length - 1) f.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Continue →', onclick: () => { step++; render(); } }));
      else f.appendChild(U.el('button', { class: 'btn btn-primary', text: opts.buttonText || 'Start using MoneyVault', onclick: finish }));
      return f;
    }

    /* ---------- step renderers ---------- */
    async function renderStep(id, box) {
      if (id === 'welcome') box.appendChild(welcome());
      if (id === 'accounts') box.appendChild(accountsForm());
      if (id === 'categories') box.appendChild(categoriesForm());
      if (id === 'income') box.appendChild(incomeForm());
      if (id === 'budget') box.appendChild(budgetForm());
      if (id === 'done') box.appendChild(donePane());
    }

    function welcome() {
      const w = U.el('div', {});
      w.appendChild(U.el('p', { class: 'soft', html: 'MoneyVault keeps your finances in a single <strong>encrypted file</strong> on your own device and your own cloud. No server, no account, no tracking. Let&apos;s set things up — this takes about a minute.' }));
      const f = U.el('div', { class: 'field-row' });
      f.appendChild(field('name', 'Vault name', opts.vaultName || 'My Finances'));
      f.appendChild(field('currency', 'Currency', 'USD'));
      w.appendChild(f);
      w.appendChild(U.el('p', { class: 'fine muted', text: 'You can change everything here later in Settings.' }));
      return w;
    }

    function accountsForm() {
      const c = U.el('div', {});
      const list = U.el('div', {});
      const renderList = () => {
        list.replaceChildren();
        draft.accounts.forEach((a, i) => list.appendChild(U.el('div', { class: 'card pad-sm mb row gap', style: 'margin:6px 0' }, [
          U.el('span', { class: 'dot', style: 'background:' + U.colorFromString(a.name) }),
          U.el('div', { class: 'grow' }, [
            U.el('div', { style: 'font-weight:600', text: a.name }),
            U.el('div', { class: 'fine muted', text: a.bankName + ' • ' + (a.accountNumber || 'no account #') + ' • ' + MV.model.accountType(a.type).label })
          ]),
          U.el('button', { class: 'icon-btn', html: '✏', title: 'Rename', onclick: async () => { const r = await U.prompt('Edit account name:', a.name, { title: 'Edit account' }); if (r) a.name = r; renderList(); } }),
          U.el('button', { class: 'icon-btn', html: '🗑', onclick: () => { draft.accounts.splice(i, 1); renderList(); } })
        ])));
        if (!draft.accounts.length) list.appendChild(U.el('p', { class: 'empty', text: 'No accounts yet. Add your checking, savings, credit cards…' }));
      };
      renderList();
      c.appendChild(U.el('h3', { text: 'Your accounts', class: 'mb' }));
      c.appendChild(list);
      c.appendChild(U.el('button', { class: 'btn btn-block', html: '+ Add account', onclick: () => addAccountModal(renderList) }));
      return c;
    }

    function addAccountModal(after) {
      const f = U.el('div', {});
      f.appendChild(fieldRow('name', 'Account name', 'Main Checking', 'type', 'Type', sel(accountTypeOptions())));
      f.appendChild(fieldRow('bankName', 'Bank / institution', '', 'accountNumber', 'Account number', ''));
      f.appendChild(fieldRow('holderName', 'Account holder name', '', 'routingNumber', 'Routing / sort / IBAN', ''));
      f.appendChild(fieldRow('openingBalance', 'Starting balance', '0.00', 'openingDate', 'Starting date (' + U.todayISO() + ')', U.todayISO()));
      const api = U.modal({
        title: 'Add account',
        body: f,
        footer: (() => {
          const fb = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
          fb.appendChild(U.el('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: () => api.close() }));
          fb.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Add account', onclick: () => {
            const v = readVals(f);
            if (!v.name) { U.toast('Name is required', 'bad'); return; }
            draft.accounts.push({
              id: U.uid('acct'), name: v.name, type: v.type, bankName: v.bankName || '',
              accountNumber: v.accountNumber || '', routingNumber: v.routingNumber || '', holderName: v.holderName || '',
              openingBalance: U.num(v.openingBalance), openingDate: v.openingDate || U.todayISO(),
              notes: '', closed: false
            });
            api.close(); if (after) after();
          } }));
          return fb;
        })()
      });
    }

    function categoriesForm() {
      const c = U.el('div', {});
      const top = U.el('div', { class: 'mb' });
      c.appendChild(top);
      const presets = [
        { id: 'minimal', name: 'Minimal', cats: [] },
        { id: 'basic', name: 'Basic', cats: MV.model.SEED_CATEGORIES.expense.slice(0, 5).flatMap(g => g[1].map(n => ({ name: n, type: 'expense', parent: g[0] }))).concat(MV.model.SEED_CATEGORIES.income.slice(0, 2).flatMap(g => g[1].map(n => ({ name: n, type: 'income', parent: g[0] })))) },
        { id: 'full', name: 'Full (recommended)', cats: MV.model.SEED_CATEGORIES.expense.flatMap(g => g[1].map(n => ({ name: n, type: 'expense', parent: g[0] }))).concat(MV.model.SEED_CATEGORIES.income.flatMap(g => g[1].map(n => ({ name: n, type: 'income', parent: g[0] })))) }
      ];
      top.appendChild(U.el('p', { class: 'soft', text: 'Choose a starter set, or customize below.' }));
      const presetWrap = U.el('div', { class: 'row wrap gap mb' });
      presets.forEach(p => {
        presetWrap.appendChild(U.el('button', { class: 'btn btn-ghost btn-sm', text: p.name, onclick: () => {
          const temp = [];
          p.cats.forEach(cat => {
            let parent = temp.find(c => c.type === cat.type && c.name === cat.parent && !c.parentId);
            if (!parent) {
              parent = { id: U.uid('cat'), name: cat.parent, type: cat.type, parentId: null, color: U.colorFromString(cat.parent), budgetable: cat.type === 'expense', system: false };
              temp.push(parent);
            }
            temp.push({ id: U.uid('cat'), name: cat.name, type: cat.type, parentId: parent.id, color: U.colorFromString(cat.parent + cat.name), budgetable: cat.type === 'expense', system: false });
          });
          draft.categories = temp;
          build();
        } }));
      });
      top.appendChild(presetWrap);
      if (!draft.categories.length) {
        const full = presets.find(p => p.id === 'full');
        if (full) {
          const temp = [];
          full.cats.forEach(cat => {
            let parent = temp.find(c => c.type === cat.type && c.name === cat.parent && !c.parentId);
            if (!parent) {
              parent = { id: U.uid('cat'), name: cat.parent, type: cat.type, parentId: null, color: U.colorFromString(cat.parent), budgetable: cat.type === 'expense', system: false };
              temp.push(parent);
            }
            temp.push({ id: U.uid('cat'), name: cat.name, type: cat.type, parentId: parent.id, color: U.colorFromString(cat.parent + cat.name), budgetable: cat.type === 'expense', system: false });
          });
          draft.categories = temp;
        }
      }
      const box = U.el('div', {});
      const build = () => {
        box.replaceChildren();
        ['expense', 'income'].forEach(type => {
          box.appendChild(U.el('h3', { class: 'mt', text: type === 'expense' ? 'Expense categories' : 'Income categories' }));
          const chips = U.el('div', { class: 'row wrap gap' });
          draftCategories(type).forEach((cat, i) => {
            chips.appendChild(U.el('span', { class: 'chip ' + (type === 'income' ? 'income' : 'expense'), style: 'padding:6px 12px', html: U.escapeHtml(cat.name) + ' <button class="chip-x" data-i="' + i + '" data-t="' + type + '" title="Remove">&times;</button>' }));
          });
          chips.appendChild(U.el('button', { class: 'btn btn-ghost btn-sm', text: '+ Add', onclick: async () => { const n = await U.prompt('New ' + type + ' category:', '', { title: 'New category' }); if (n) { draft.categories.push({ id: U.uid('cat'), name: n, type: type, parentId: null, color: U.colorFromString(n), budgetable: type === 'expense', system: false }); build(); } } }));
          box.appendChild(chips);
        });
        U.on(box, '.chip-x', 'click', (e, btn) => {
          const i = +btn.dataset.i, t = btn.dataset.t;
          const pool = draftCategories(t);
          const cat = pool[i];
          if (cat) draft.categories = draft.categories.filter(c => c.id !== cat.id);
          build();
        });
      };
      build();
      c.appendChild(box);
      return c;
    }
    function draftCategories(type) { return draft.categories.filter(c => c.type === type); }

    function incomeForm() {
      const c = U.el('div', {});
      c.appendChild(U.el('p', { class: 'soft', text: 'If your pay fluctuates, leave this blank and you can add sources later in the Budget tab.' }));
      const list = U.el('div', {});
      const renderList = () => {
        list.replaceChildren();
        draft.schedules.forEach((s, i) => list.appendChild(U.el('div', { class: 'card pad-sm mb row gap', style: 'margin:6px 0' }, [
          U.el('div', { class: 'grow' }, [
            U.el('div', { style: 'font-weight:600', text: s.name }),
            U.el('div', { class: 'fine muted', text: MV.util.fmtMoney(s.amount) + ' • ' + MV.model.FREQUENCIES.find(f => f.id === s.frequency).label + ' • next ' + s.nextDate })
          ]),
          U.el('button', { class: 'icon-btn', html: '🗑', onclick: () => { draft.schedules.splice(i, 1); renderList(); } })
        ])));
        if (!draft.schedules.length) list.appendChild(U.el('p', { class: 'empty muted', text: 'No income sources yet.' }));
      };
      const f = U.el('div', { class: 'field-row ' });
      f.appendChild(field('srcName', 'Name (e.g. "Main job")', 'Paycheck'));
      f.appendChild(field('srcAmount', 'Net amount per check', '1000.00'));
      f.appendChild(field('srcFreq', 'Frequency', sel(freqOptions())));
      f.appendChild(field('srcNext', 'Next pay date', U.todayISO()));
      const addBtn = U.el('button', { class: 'btn btn-block', html: '+ Add income source', onclick: () => {
        const n = U.$('#srcName', f).value, amt = U.num(U.$('#srcAmount', f).value), freq = U.$('#srcFreq', f).value, next = U.$('#srcNext', f).value;
        if (!n || amt <= 0) { U.toast('Enter a name and amount', 'bad'); return; }
        draft.schedules.push({ id: U.uid('sch'), name: n, amount: amt, frequency: freq, nextDate: next, accountId: draft.accounts[0] ? draft.accounts[0].id : null, dates: [], notes: '' });
        renderList();
        U.$('#srcName', f).value = ''; U.$('#srcAmount', f).value = '';
      } });
      renderList();
      c.appendChild(list); c.appendChild(f); c.appendChild(addBtn);
      return c;
    }

    function budgetForm() {
      const c = U.el('div', {});
      const opts = [
        { id: 'paycheck', icon: '💵', title: 'Paycheck by paycheck', desc: 'Plan what each individual paycheck pays for — great when you live check to check.' },
        { id: 'monthly', icon: '📅', title: 'Whole month', desc: 'Plan against a monthly income total across all paychecks.' },
        { id: 'both', icon: '⚖', title: 'Both', desc: 'Enter a monthly budget and also split it across your paychecks.' }
      ];
      const mode = U.el('span', { class: 'hidden', id: 'budget-mode', text: MV.store.data.settings.budgetMode || 'monthly' });
      opts.forEach(o => {
        c.appendChild(U.el('label', { class: 'card row gap', style: 'cursor:pointer;margin-bottom:8px;padding:16px' }, [
          U.el('input', { type: 'radio', name: 'budgetMode', value: o.id, checked: (MV.store.data.settings.budgetMode === o.id || (o.id === 'monthly' && !MV.store.data.settings.budgetMode)) }),
          U.el('div', { class: 'grow' }, [
            U.el('div', { style: 'font-weight:600', text: o.icon + ' ' + o.title }),
            U.el('div', { class: 'fine muted', text: o.desc })
          ])
        ]));
      });
      c.appendChild(mode);
      return c;
    }

    function donePane() {
      const c = U.el('div', { class: 'center', style: 'padding:20px 0' });
      c.appendChild(U.el('div', { class: 'brand-mark', style: 'width:64px;height:64px;font-size:20px;margin:0 auto 14px', text: '✓' }));
      c.appendChild(U.el('h2', { text: 'Setup complete!' }));
      c.appendChild(U.el('p', { class: 'soft', text: 'You can now import bank CSV files, reconcile your ledger, budget per paycheck, scan receipts, and lock everything behind your master password.' }));
      c.appendChild(U.el('p', { class: 'fine muted', text: 'Tip: download your .mvault file now and drop it into Dropbox/OneDrive/Google Drive to sync between devices.' }));
      const saveWrap = U.el('div', { class: 'mt' });
      saveWrap.appendChild(U.el('button', { class: 'btn btn-sm', text: 'Save vault now (choose location)', onclick: async () => {
        try { await MV.store.chooseLocation(); U.toast('Vault saved', 'good'); } catch (e) { console.error(e); }
      } }));
      saveWrap.appendChild(U.el('button', { class: 'btn btn-sm btn-ghost', style: 'margin-left:8px', text: 'Download .mvault', onclick: async () => {
        try { await MV.store.saveCurrent(); } catch (e) { console.error(e); }
      } }));
      c.appendChild(saveWrap);
      return c;
    }

    /* ---------- finish ---------- */
    function finish() {
      const d = MV.store.data;
      const vals = readVals(host.querySelector('.wizard-body'));
      if (vals.budgetMode) d.settings.budgetMode = vals.budgetMode;
      const totalAccts = draft.accounts.length;
      draft.accounts.forEach(a => { a.openingBalance = U.num(a.openingBalance); d.accounts.push(a); });
      const totalCats = draft.categories.length;
      d.categories = draft.categories.slice();
      const totalSched = draft.schedules.length;
      draft.schedules.forEach(s => { d.schedules.push(s); });
      if (!d.schedules.length && d.settings.budgetMode === 'both') d.settings.budgetMode = 'monthly';
      d.meta.wizardComplete = true;
      MV.store.emit();
      host.classList.add('hidden');
      if (opts.onFinish) opts.onFinish({ accounts: totalAccts, categories: totalCats, schedules: totalSched });
    }

    render();
  };

  /* ---------- small form helpers ---------- */
  function field(id, label, val) {
    let control;
    if (val && val.nodeType === 1) {
      control = val;
      if (id && !control.id) control.id = id;
    } else {
      control = U.el('input', { id: id, value: val || '', placeholder: label });
    }
    return U.el('label', { class: 'field' }, [U.el('span', { text: label }), control]);
  }
  function fieldRow(id1, l1, v1, id2, l2, v2) {
    const w = U.el('div', { class: 'field-row' });
    w.appendChild(field(id1, l1, v1));
    w.appendChild(field(id2, l2, v2));
    return w;
  }
  function sel(opts) {
    const s = U.el('select', {});
    opts.forEach(o => s.appendChild(U.el('option', { value: o.id, text: o.label })));
    return s;
  }
  function accountTypeOptions() { return MV.model.ACCOUNT_TYPES.map(t => ({ id: t.id, label: t.label })); }
  function freqOptions() { return MV.model.FREQUENCIES.map(f => ({ id: f.id, label: f.label })); }
  function readVals(root) {
    const out = {};
    U.$$('input, select, textarea', root).forEach(el => {
      if (el.type === 'radio') { if (!(el.name in out) && el.checked) out[el.name] = el.value; return; }
      if (el.type === 'checkbox') { out[el.name || el.id] = el.checked; return; }
      out[el.id || el.name] = el.value;
    });
    return out;
  }
})(window);