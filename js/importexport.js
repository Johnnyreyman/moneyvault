/* ============================================================
   importexport.js — CSV import (mapping UI), QIF import,
   CSV/QIF/JSON export, JSON backup/restore
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const M = MV.model;
  const CSV = MV.csv;
  const IE = MV.importexport = {};

  /* ================== CSV IMPORT MODAL ================== */
  IE.csvModal = function (accountId) {
    const d = MV.store.data;
    let text = '', analyzed = null, roleMap = {};
    const state = { accountId: accountId || (d.accounts[0] && d.accounts[0].id) || '', dateFormats: ['auto'], skipFirstRow: false };

    UI();

    function UI() {
      const body = U.el('div', {});
      const drop = U.el('div', { class: 'dropzone', html: 'Drop a bank CSV here, or <b>click to browse</b>' });
      const fileInput = U.el('input', { type: 'file', accept: '.csv,.tsv,text/csv,text/plain,text/tab-separated-values,.txt', class: 'csv-file', style: 'display:none' });
      drop.appendChild(fileInput);
      drop.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => { if (fileInput.files && fileInput.files[0]) loadFile(fileInput.files[0]); });
      drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
      drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag'); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadFile(f); });

      const mapping = U.el('div', { id: 'csv-mapping', class: 'hidden mt' });
      body.appendChild(drop); body.appendChild(mapping);

      const foot = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
      const api = U.modal({ title: 'Import transactions from CSV', body: body, footer: foot, wide: true });
      foot.appendChild(U.el('button', { class: 'btn btn-primary', text: 'Import filtered rows', onclick: doImport }));

      async function loadFile(file) {
        try {
          text = await U.readFileText(file);
          analyzed = CSV.analyze(text);
          roleMap = {};
          analyzed.headers.forEach((h, i) => { roleMap[i] = analyzed.roles[i].role; });
          buildMapping(api);
        } catch (e) { console.error(e); U.toast('Could not read file: ' + e.message, 'bad'); }
      }
      function buildMapping() {
        const f = U.el('div', {});
        f.appendChild(U.el('h3', { text: 'Map your columns' }));
        const tbl = U.el('table', { class: 'mb', style: 'font-size:12.5px' });
        const thead = U.el('thead', {}, U.el('tr', {}, [th('Detected column'), th('Means'), th('Sample values')]));
        const tbody = U.el('tbody', {});
        analyzed.headers.forEach((h, i) => {
          const select = U.el('select', { 'data-col': i });
          CSV.ROLE_FIELDS.forEach(r => { const o = U.el('option', { value: r.role, text: r.label }); if (r.role === roleMap[i]) o.selected = true; select.appendChild(o); });
          select.appendChild(U.el('option', { value: 'ignore' }));
          select.value = roleMap[i];
          select.addEventListener('change', () => { roleMap[i] = select.value; previewUpdate(); });
          tbody.appendChild(U.el('tr', {}, [
            td(U.el('b', { text: h })),
            td(select),
            td(U.el('i', { class: 'muted', text: samples(i) }))
          ]));
        });
        tbl.appendChild(thead); tbl.appendChild(tbody);
        f.appendChild(tbl);

        // options
        const opts = U.el('div', { class: 'field-row' }, [
          U.el('label', { class: 'field' }, [U.el('span', { text: 'Import to account' }), (acctSel(), U.el('select', { id: 'csv-account' }))]),
          U.el('label', { class: 'field' }, [U.el('span', { text: 'Date format' }), (dateSel(), U.el('select', { id: 'csv-datefmt' }))])
        ]);
        // prefill account select
        const acctTarget = U.$('#csv-account', opts);
        d.accounts.forEach(a => acctTarget.appendChild(U.el('option', { value: a.id, text: a.name })));
        if (state.accountId) acctTarget.value = state.accountId;
        acctTarget.addEventListener('change', () => state.accountId = acctTarget.value);
        const dtSel = U.$('#csv-datefmt', opts);
        dtSel.addEventListener('change', () => { state.dateFormats = [dtSel.value]; previewUpdate(); });
        f.appendChild(opts);

        f.appendChild(U.el('label', { class: 'check mb' }, [U.el('input', { type: 'checkbox', id: 'csv-skip', checked: state.skipFirstRow, onchange: e => { state.skipFirstRow = e.target.checked; previewUpdate(); } }), U.el('span', { text: 'First row contains headers (skip it)' })]));

        const preview = U.el('div', { id: 'csv-preview' });
        const info = U.el('p', { id: 'csv-info', class: 'fine muted mt' });
        f.appendChild(preview); f.appendChild(info);

        body.q = f;
        mapping.replaceChildren(f);
        mapping.classList.remove('hidden');
        previewUpdate();
      }

      function samples(colIdx) {
        return analyzed.body.slice(0, 3).map(r => r[colIdx]).filter(s => s !== undefined && s !== '').join(' · ');
      }
      function previewUpdate() {
        const p = U.$('#csv-preview');
        if (!p) return;
        const skipped = state.skipFirstRow ? 1 : 0;
        const roleMapAdj = {};
        analyzed.headers.forEach((h, i) => roleMapAdj[i] = roleMap[i]);
        const subset = U.deepClone(analyzed);
        subset.body = analyzed.body.slice(skipped);
        const conv = CSV.convert(subset, roleMapAdj, { dateFormats: state.dateFormats });
        const errs = conv.transactions.filter(t => t.error);
        const okRows = conv.transactions.filter(t => !t.error);
        // table preview
        p.replaceChildren();
        p.appendChild(U.el('h3', { class: 'mt', text: 'Preview' }));
        const tbl = U.el('table', { style: 'font-size:12.5px' }, U.el('thead', {}, U.el('tr', {}, ['Date', 'Payee', 'Amount', 'Category'].map(h => th(h)))));
        const tb = U.el('tbody', {});
        okRows.slice(0, 6).forEach(t => tb.appendChild(U.el('tr', {}, [td(t.date), td(t.payeeName), td(U.el('span', { class: 'amount ' + (t.amount < 0 ? 'neg' : 'pos'), text: t.amount.toFixed(2) })), td(t.categoryRaw || '—')])));
        if (!okRows.length) tb.appendChild(U.el('tr', {}, [td(U.el('td', { colspan: 4, class: 'muted', text: 'No mappable rows yet' }))]));
        tbl.appendChild(tb); p.appendChild(tbl);
        U.$('#csv-info', p.parentElement).textContent = 'Parsed ' + analyzed.body.length + ' rows: ' + okRows.length + ' valid, ' + errs.length + ' with errors. ' + (errs[0] ? 'First error: ' + errs[0].error : '');
      }

      function finalize() {
        const skipped = state.skipFirstRow ? 1 : 0;
        const subset = U.deepClone(analyzed);
        subset.body = analyzed.body.slice(skipped);
        const conv = CSV.convert(subset, roleMap, { dateFormats: state.dateFormats });
        const acctId = state.accountId || (d.accounts[0] && d.accounts[0].id);
        if (!acctId) { U.toast('Add an account first', 'bad'); return null; }
        const acct = M.account(d, acctId);
        if (!acct) return null;
        // category resolution
        const catByName = {};
        d.categories.forEach(c => { catByName[c.name.toLowerCase()] = c; });
        let createdCat = 0, skippedDup = 0, added = 0, errors = 0;
        const existingKeys = new Set();
        d.transactions.forEach(t => existingKeys.add(hashKey(t.accountId, t.date, t.amount, t.payeeName, t.memo)));

        conv.transactions.forEach(t => {
          if (t.error) { errors++; return; }
          // resolve category
          let catId = null;
          if (t.categoryRaw) {
            const k = t.categoryRaw.trim().toLowerCase();
            catId = (catByName[k] && catByName[k].id) || null;
            if (!catId) { const c = { id: U.uid('cat'), name: t.categoryRaw.trim(), type: t.amount < 0 ? 'expense' : 'income', parentId: null, color: U.colorFromString(t.categoryRaw), budgetable: true, system: false }; d.categories.push(c); catByName[k] = c; catId = c.id; createdCat++; }
          }
          const hk = hashKey(acctId, t.date, t.amount, t.payeeName, t.memo);
          if (existingKeys.has(hk)) { skippedDup++; return; }
          existingKeys.add(hk);
          d.transactions.push({
            id: U.uid('tx'), accountId: acctId, date: t.date, payeeName: t.payeeName || '',
            payeeId: null, memo: t.memo || '', amount: t.amount, categoryId: catId,
            splits: [], transferAccountId: null, cleared: 'uncleared', receiptId: null,
            createdAt: new Date().toISOString(), source: 'import'
          });
          if (t.payeeName && !d.payees.find(p => p.name.toLowerCase() === t.payeeName.toLowerCase())) d.payees.push({ id: U.uid('pay'), name: t.payeeName, defaultCategoryId: catId, notes: '' });
          added++;
        });
        return { added, skippedDup, createdCat, errors };
      }
      function hashKey(acctId, date, amount, payee, memo) {
        return [acctId, date, U.round2(amount), (payee || '').trim().toLowerCase(), (memo || '').trim().toLowerCase()].join('|');
      }
      function doImport() {
        const r = finalize();
        if (!r) return;
        MV.store.emit();
        U.toast('Imported ' + r.added + ' transactions' + (r.skippedDup ? ', ' + r.skippedDup + ' duplicates skipped' : '') + (r.errors ? ', ' + r.errors + ' with errors' : ''), r.errors ? 'warn' : 'good', 4000);
        api.close();
      }
      function acctSel() { return null; }
      function dateSel() { return U.el('select', { id: 'csv-datefmt' }, [
        U.el('option', { value: 'auto', text: 'Auto-detect' }),
        U.el('option', { value: 'ymd', text: 'Year-Month-Day (2026-10-08)' }),
        U.el('option', { value: 'mdy', text: 'Month/Day/Year (10/08/2026)' }),
        U.el('option', { value: 'dmy', text: 'Day/Month/Year (08/10/2026)' })
      ]); }
      function th(t, w) { return U.el('th', { text: t }); }
      function td(c) { const el = U.el('td', { style: 'white-space:normal;min-width:140px' }); c && el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); return el; }
    }
  };

  /* ================== QIF IMPORT ================== */
  IE.qifModal = function () {
    const api = U.modal({ title: 'Import QIF', body: U.el('div', {}, [
      U.el('p', { class: 'soft', text: 'Choose a Quicken QIF file exported from your bank or old software.' }),
      U.el('label', { class: 'field' }, [U.el('span', { text: 'Import into account' }), U.el('select', { id: 'qif-account' }, (MV.store.data.accounts || []).map(a => U.el('option', { value: a.id, text: a.name })))]),
      U.el('div', { class: 'dropzone', html: 'Choose QIF file…' })
    ]), footer: U.el('div', { class: 'row gap', style: 'margin-left:auto' }, [U.el('button', { class: 'btn btn-primary', text: 'Import', onclick: () => done() })]), wide: true });
    const dz = api.body.querySelector('.dropzone');
    let qifText = '';
    const qifInput = U.el('input', { type: 'file', accept: '.qif', style: 'display:none' });
    dz.appendChild(qifInput);
    dz.addEventListener('click', () => qifInput.click());
    qifInput.addEventListener('change', () => { const f = qifInput.files && qifInput.files[0]; if (f) U.readFileText(f).then(t => { qifText = t; dz.innerHTML = 'Loaded ' + f.name; }); });
    function done() {
      const acctId = U.$('#qif-account', api.body).value;
      if (!qifText) { U.toast('Choose a QIF file first', 'bad'); return; }
      const res = IE.parseQIF(qifText, acctId);
      MV.store.emit();
      U.toast('Imported ' + res.added + ' QIF transactions', 'good');
      api.close();
    }
  };

  IE.parseQIF = function (text, accountId) {
    const d = MV.store.data;
    if (!accountId && d.accounts[0]) accountId = d.accounts[0].id;
    const records = [];
    let rec = null;
    text.split(/\r?\n/).forEach(line => {
      const l = line.trim();
      if (!l) return;
      if (l === '^') { if (rec && rec.D) records.push(rec); rec = null; return; }
      if (!rec) rec = {};
      const tag = l.charAt(0), val = l.slice(1).trim();
      if (tag === 'D') rec.D = val;
      else if (tag === 'T') rec.T = val.replace(/[^\d.\-]/g, '');
      else if (tag === 'P') rec.P = val;
      else if (tag === 'M') rec.M = val;
      else if (tag === 'N') rec.N = val;
      else if (tag === 'L') rec.L = val;
      else if (tag === 'U') rec.U = val;
    });
    if (rec && rec.D) records.push(rec);
    const catByName = {}; d.categories.forEach(c => catByName[c.name.toLowerCase()] = c);
    let added = 0, skipped = 0;
    const existing = new Set(d.transactions.map(t => [t.accountId, t.date, t.amount, (t.payeeName||'').toLowerCase()].join('|')));
    records.forEach(r => {
      const date = U.toISO(U.parseDate(r.D));
      const amount = U.num(r.T || r.U);
      if (!date || !amount) { skipped++; return; }
      let catId = null;
      if (r.L) { const k = r.L.toLowerCase(); const cat = catByName[k] || catByName[k.split(':')[0]]; catId = cat ? cat.id : null; }
      const key = [accountId, date, amount, (r.P||'').toLowerCase()].join('|');
      if (existing.has(key)) { skipped++; return; }
      existing.add(key);
      d.transactions.push({ id: U.uid('tx'), accountId, date, payeeName: r.P || '', memo: r.M || '', amount: U.round2(amount), categoryId: catId, splits: [], transferAccountId: null, cleared: 'uncleared', receiptId: null, createdAt: new Date().toISOString() });
      added++;
    });
    return { added, skipped };
  };

  /* ================== EXPORTS ================== */
  IE.exportCSV = function (scope) {
    const d = MV.store.data;
    let txs = d.transactions;
    if (scope && scope.accountId) txs = txs.filter(t => M.txPortionAccountIds(d, t).indexOf(scope.accountId) >= 0);
    U.download((scope && scope.accountId ? M.account(d, scope.accountId).name + '-' : 'All-accounts-') + U.todayISO() + '.csv', CSV.exportTransactions(d, txs), 'text/csv');
    U.toast('CSV exported', 'good');
  };

  IE.exportQIF = function (accountId) {
    const d = MV.store.data;
    const acct = M.account(d, accountId);
    let out = '!Type:Bank\n';
    d.transactions.filter(t => M.txPortionAccountIds(d, t).indexOf(accountId) >= 0 && !t.transferAccountId).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).forEach(t => {
      const splits = M.txSplitRows(t);
      if (splits.length) {
        splits.forEach(r => {
          if ((r.accountId || t.accountId) !== accountId) return;
          const pAmt = Number(r.amount);
          out += 'D' + t.date + '\n';
          out += 'T' + pAmt.toFixed(2) + '\n';
          if (t.payeeName) out += 'P' + t.payeeName + '\n';
          if (r.memo || t.memo) out += 'M' + (r.memo || t.memo) + '\n';
          if (r.categoryId) out += 'L' + M.categoryFullName(d, r.categoryId) + '\n';
          out += '^\n';
        });
      } else {
        out += 'D' + t.date + '\n';
        out += 'T' + Number(t.amount).toFixed(2) + '\n';
        if (t.payeeName) out += 'P' + t.payeeName + '\n';
        if (t.memo) out += 'M' + t.memo + '\n';
        if (t.categoryId) out += 'L' + M.categoryFullName(d, t.categoryId) + '\n';
        out += '^\n';
      }
    });
    U.download((acct ? acct.name : 'account') + '-transactions.qif', out, 'text/plain');
    U.toast('QIF exported', 'good');
  };

  IE.backupJSON = function () {
    const data = U.deepClone(MV.store.data);
    // strip receipt images by default (they can bloat) — offer option later
    data.receipts = (data.receipts || []).map(r => ({ id: r.id, name: r.name, ocrText: r.ocrText, merchant: r.merchant, amount: r.amount, date: r.date, mime: r.mime }));
    data.receipts.map(r => delete r.data);
    data._backup = { exportedAt: new Date().toISOString(), appVersion: MV.APP_VERSION };
    U.download('MoneyVault-backup-' + U.todayISO() + '.json', JSON.stringify(data, null, 2), 'application/json');
    U.toast('JSON backup downloaded', 'good');
  };

  IE.importBackup = async function () {
    const file = await U.pickFile('.json,application/json');
    if (!file) return;
    try {
      const text = await U.readFileText(file);
      const data = JSON.parse(text);
      if (!data || !data.transactions || !data.accounts) throw new Error('Not a MoneyVault backup');
      if (await U.confirm('Replace the current database with this backup? Your current data will be overwritten after the next save.', { danger: true })) {
        // keep receipts images if present
        MV.store.data = MV.model.sanitizeData(U.deepClone(data));
        MV.store.data.meta.wizardComplete = true;
        MV.store.emit();
        U.toast('Backup restored', 'good');
      }
    } catch (e) { console.error(e); U.toast('Backup import failed: ' + e.message, 'bad'); }
  };
})(window);