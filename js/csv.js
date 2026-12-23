/* ============================================================
   csv.js — CSV import engine
   Pure functions: detect roles by header name, preview mapping,
   produce normalized transactions, and deduplicate.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const C = MV.csv = {};

  C.ROLE_FIELDS = [
    { role: 'date', label: 'Date', auto: /^(date|trans.?date|posted date|transaction date|valuedate|effect|book date|活动日期)$/i },
    { role: 'payee', label: 'Payee / Description', auto: /^(payee|description|desc|memo|name|merchant|narrative|details|transaction|info|beneficiary|payments?|expense|商户)$/i },
    { role: 'category', label: 'Category', auto: /^(category|categor|type|group|detail)$/i },
    { role: 'memo', label: 'Memo / Note', auto: /^(memo|note|remarks|comment|extra|reference|ref)$/i },
    { role: 'amount', label: 'Amount (single)', auto: /^(amount|amt|value|sum|transaction amount|总金额|金额)$/i },
    { role: 'debit', label: 'Debit (out)', auto: /^(debit|withdrawal|withdraw|money.?out|outflow|charge|支出|支出金额)$/i },
    { role: 'credit', label: 'Credit (in)', auto: /^(credit|deposit|deposits?|money.?in|inflow|payment|收入|收入金额)$/i },
    { role: 'type', label: 'Type (D/C)', auto: /^(type|debit\/credit|d\/c|txn ?type|dr\/cr|transaction type)$/i }
  ];

  /* ------- analyze: rows + best-guess roles for the header ------- */
  C.analyze = function (text) {
    const rows = U.parseCSV(text);
    if (!rows.length) return { rows: [], headers: [], body: [], roles: {}, joined: '' };
    let headers = rows[0], body = rows.slice(1);
    // try to detect a header row if the first line looks like data
    const guess = headers.map(h => C.guessRole(String(h || '').trim()));
    const looksLikeHeader = guess.some(r => r.confident);
    if (!looksLikeHeader) {
      headers = headers.map((h, i) => 'Column ' + (i + 1));
      body = rows;
    }
    const roles = {};
    headers.forEach((h, i) => { roles[i] = C.guessRole(String(h || '').trim()); });
    return { rows: rows, headers: headers, body: body, roles: roles };
  };

  C.guessRole = function (colName) {
    const n = (colName || '').toLowerCase().trim();
    if (!n) return { role: 'ignore', confident: true, source: 'blank' };
    let best = null;
    C.ROLE_FIELDS.forEach(f => {
      if (f.auto.test(n) && (!best || f === best)) best = f;
    });
    if (best) return { role: best.role, label: best.label, confident: true, source: 'header' };
    // heuristic on content isn't possible pre-view; default
    return { role: 'payee', label: 'Payee / Description', confident: false, source: 'guess' };
  };

  /* ------- produce transactions from body rows using a role map ------- */
  // roleMap = { colIndex: role }
  C.convert = function (analyzed, roleMap, opts) {
    opts = opts || {};
    const out = [];
    const payeeSets = new Set();
    analyzed.body.forEach((row, ri) => {
      const dateStr = col(row, roleMap, 'date');
      const payee = (col(row, roleMap, 'payee') || '').trim();
      const memo = (col(row, roleMap, 'memo') || '').trim() || payee;
      const category = (col(row, roleMap, 'category') || '').trim();
      const typeVal = String(col(row, roleMap, 'type') || '').trim().toLowerCase();
      let amount = U.num(col(row, roleMap, 'amount'));
      const debit = U.num(col(row, roleMap, 'debit'));
      const credit = U.num(col(row, roleMap, 'credit'));

      if (/^(debit|dr|d|withdrawal|out|charge|支出)/.test(typeVal)) amount = -Math.abs(amount);
      else if (/^(credit|cr|c|deposit|in|payment|收入)/.test(typeVal)) amount = Math.abs(amount);
      if (roleExists(roleMap, 'debit') || roleExists(roleMap, 'credit')) {
        amount = (debit ? -Math.abs(debit) : 0) + (credit ? Math.abs(credit) : 0);
      }
      if (amount === 0 && !debit && !credit) return; // skip empty rows

      const date = C.parseImportDate(dateStr, opts);
      if (!date) { out.push({ error: dateStr ? 'Bad date "' + dateStr + '" on row ' + (ri + 1) : 'Missing date on row ' + (ri + 1), row: ri }); return; }

      let payeeID = null;
      if (payee) {
        const key = payee.toLowerCase();
        payeeSets.add(key);
        payeeID = { ephemeral: true, name: payee, key: key };
      }
      out.push({
        date: date,
        payeeName: payee,
        memo: (memo || '').slice(0, 300),
        amount: U.round2(amount),
        categoryRaw: category,
        sourceRow: ri + 2
      });
    });
    return { transactions: out, payees: Array.from(payeeSets) };
  };

  function col(row, roleMap, role) {
    let idx = -1;
    for (const k in roleMap) if (roleMap[k] === role) { idx = +k; break; }
    return idx >= 0 ? row[idx] : '';
  }
  function roleExists(roleMap, role) { return Object.values(roleMap).indexOf(role) >= 0; }

  C.parseImportDate = function (str, opts) {
    if (!str) return null;
    const s = String(str).trim();
    const fmts = (opts && opts.dateFormats) || ['auto'];
    if (fmts.indexOf('auto') >= 0 || fmts.indexOf('auto') === 0 && fmts.length === 1) {
      const d = U.parseDate(s);
      // distinguish M/D/Y vs D/M/Y when ambiguous
      let m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
      if (m) {
        let y = +m[3]; if (y < 100) y += 2000;
        const a = +m[1], b = +m[2];
        if (a > 12 && b <= 12) return new Date(y, b - 1, a).toISOString().slice(0, 10); // d/m/y
        return new Date(y, a - 1, b).toISOString().slice(0, 10); // m/d/y default
      }
      return d ? d.toISOString().slice(0, 10) : null;
    }
    const sep = s.match(/[^0-9]/) ? s.match(/[^0-9]/)[0] : '-';
    const parts = s.split(sep);
    if (fmts.indexOf('ymd') >= 0 && parts.length === 3) return parts[0] + '-' + pad(parts[1]) + '-' + pad(parts[2]);
    if (fmts.indexOf('mdy') >= 0 && parts.length === 3) { let y = +parts[2]; if (y < 100) y += 2000; return y + '-' + pad(parts[0]) + '-' + pad(parts[1]); }
    if (fmts.indexOf('dmy') >= 0 && parts.length === 3) { let y = +parts[2]; if (y < 100) y += 2000; return y + '-' + pad(parts[1]) + '-' + pad(parts[0]); }
    return null;
  };
  function pad(n) { return String(n).padStart(2, '0'); }

  /* ------- string to CSV (export) ------- */
  C.exportTransactions = function (data, txs) {
    const rows = [['Date', 'Account', 'Payee', 'Category', 'Memo', 'Amount', 'Cleared']];
    txs.forEach(t => {
      const splitRows = MV.model.txSplitRows(t);
      if (splitRows.length) {
        splitRows.forEach(r => {
          const accId = r.accountId || t.accountId;
          const acct = MV.model.account(data, accId);
          const cat = MV.model.categoryFullName(data, r.categoryId) || '';
          const memo = r.memo || t.memo || '';
          rows.push([t.date, acct ? acct.name : '', t.payeeName || '', cat, memo, Number(r.amount).toFixed(2), t.cleared]);
        });
      } else {
        const acct = MV.model.account(data, t.accountId);
        rows.push([t.date, acct ? acct.name : '', t.payeeName || '', MV.model.txCategorySummary(data, t), t.memo || '', Number(t.amount).toFixed(2), t.cleared]);
      }
    });
    return U.stringifyCSV(rows);
  };
})(window);