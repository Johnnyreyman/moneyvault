/* ============================================================
   util.js — DOM + formatting helpers, modal, toast, downloads
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};

  const U = MV.util = {};

  /* ---------- ids & basic helpers ---------- */
  U.uid = function (prefix) {
    const rnd = (global.crypto && crypto.getRandomValues)
      ? Array.from(crypto.getRandomValues(new Uint8Array(8))).map(b => b.toString(16).padStart(2, '0')).join('')
      : Math.random().toString(16).slice(2, 18);
    return (prefix || 'id') + '_' + rnd;
  };
  U.clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  U.escapeHtml = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  };
  U.deepClone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

  /* ---------- number / date / currency ---------- */
  U.round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  U.num = function (v) {
    if (v === '' || v === null || v === undefined) return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let s = String(v).trim().replace(/[\s$€£¥₹]/g, '');
    const parenNeg = /^\(.*\)$/.test(s);
    s = s.replace(/[()]/g, '');
    const lastC = s.lastIndexOf(','), lastD = s.lastIndexOf('.');
    const after = s.slice(Math.max(lastC, lastD) + 1);
    const finalSepIsComma = lastC >= 0 && lastC > lastD && /^\d{1,2}$/.test(after);
    if (finalSepIsComma) {
      // European: dots = thousands, comma = decimal  (1.234,56 | 12,50)
      s = s.replace(/\./g, '').replace(/,/g, '.');
    } else {
      s = s.replace(/,/g, '');
      const dots = (s.match(/\./g) || []).length;
      if (dots > 1) s = s.replace(/\./g, ''); // dotted thousands 1.234.567
    }
    let n = parseFloat(s);
    if (parenNeg && n > 0) n = -n;
    return isFinite(n) ? n : 0;
  };
  U.fmtMoney = function (n, currency) {
    const cur = (currency || (MV.store && MV.store.data && MV.store.data.settings && MV.store.data.settings.currency)) || 'USD';
    const v = U.round2(U.num(n));
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(v);
    } catch (e) {
      return (v < 0 ? '-' : '') + '$' + Math.abs(v).toFixed(2);
    }
  };
  U.fmtSigned = function (n, currency) {
    const v = U.round2(U.num(n));
    const s = U.fmtMoney(Math.abs(v), currency);
    return (v < 0 ? '−' : '+') + s.replace('-', '');
  };
  U.fmtNumber = (n, d) => new Intl.NumberFormat(undefined, { minimumFractionDigits: d || 2, maximumFractionDigits: d || 2 }).format(U.num(n));

  U.todayISO = () => U.toISO(new Date());
  U.toISO = function (d) {
    const dt = (d instanceof Date) ? d : new Date(d);
    if (isNaN(dt)) return '';
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  };
  U.parseDate = function (str) {
    if (!str) return null;
    if (str instanceof Date) return str;
    const s = String(str).trim();
    let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/); // ISO
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/); // US-ish M/D/Y
    if (m) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]); }
    const d = new Date(s);
    return isNaN(d) ? null : d;
  };
  U.monthKey = (d) => { const dt = (d instanceof Date) ? d : U.parseDate(d) || new Date(); return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0'); };
  U.monthLabel = function (key) {
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  };
  U.fmtDate = function (iso) {
    const d = U.parseDate(iso);
    return d ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : (iso || '');
  };
  U.addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  U.daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();

  /* ---------- DOM ---------- */
  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  U.el = function (tag, attrs, children) {
    const e = document.createElement(tag);
    if (attrs && typeof attrs.nodeType === 'number') { children = attrs; attrs = null; }
    if (attrs) for (const k in attrs) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.startsWith('on') && typeof attrs[k] === 'function') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    }
    if (children != null) (Array.isArray(children) ? children : [children]).forEach(c => {
      if (c == null || c === false) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  };
  U.on = function (root, selector, evt, handler) {
    root.addEventListener(evt, function (e) {
      const t = e.target.closest(selector);
      if (t && root.contains(t)) handler(e, t);
    });
  };

  /* ---------- toast ---------- */
  U.toast = function (msg, kind, ms) {
    const host = document.getElementById('toasts');
    if (!host) return;
    const t = U.el('div', { class: 'toast ' + (kind || ''), text: msg });
    host.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, ms || 3200);
  };

  /* ---------- busy ---------- */
  U.busy = function (on, text) {
    const b = document.getElementById('busy');
    if (!b) return;
    if (text) document.getElementById('busy-text').textContent = text;
    b.classList.toggle('hidden', !on);
  };

  /* ---------- modal ---------- */
  U.modal = function (opts) {
    const root = document.getElementById('modal-root');
    const backdrop = U.el('div', { class: 'modal-backdrop' });
    const modal = U.el('div', { class: 'modal' + (opts.wide ? ' wide' : '') });
    const head = U.el('div', { class: 'modal-head' }, [
      U.el('h3', { text: opts.title || '' }),
      U.el('button', { class: 'icon-btn', html: '&times;', onclick: close })
    ]);
    const body = U.el('div', { class: 'modal-body' });
    if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
    modal.appendChild(head); modal.appendChild(body);

    let footEl = null;
    if (opts.footer) {
      footEl = U.el('div', { class: 'modal-foot' });
      if (typeof opts.footer === 'string') footEl.innerHTML = opts.footer; else footEl.appendChild(opts.footer);
      modal.appendChild(footEl);
    }
    backdrop.appendChild(modal);
    root.appendChild(backdrop);

    function onKey(e) { if (e.key === 'Escape') close(); }
    backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);

    function close() {
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      if (opts.onClose) opts.onClose();
    }
    const api = { close, backdrop, modal, body, footer: footEl };
    if (opts.onMount) opts.onMount(api);
    return api;
  };
  U.confirm = function (message, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      let settled = false;
      const finish = (val) => { if (settled) return; settled = true; api.close(); resolve(val); };
      const api = U.modal({
        title: opts.title || 'Please confirm',
        body: U.el('p', { text: message, style: 'margin:0;color:var(--text-soft)' }),
        footer: (() => {
          const f = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
          f.appendChild(U.el('button', { class: 'btn btn-ghost', text: opts.cancel || 'Cancel', onclick: () => finish(false) }));
          f.appendChild(U.el('button', { class: 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary'), text: opts.ok || 'Confirm', onclick: () => finish(true) }));
          return f;
        })(),
        onClose: () => { if (!settled) { settled = true; resolve(false); } }
      });
    });
  };
  U.prompt = function (message, defaultValue, opts) {
    opts = opts || {};
    return new Promise(resolve => {
      let settled = false;
      const finish = (val) => { if (settled) return; settled = true; api.close(); resolve(val); };
      const input = U.el('input', { type: opts.type || 'text', value: defaultValue == null ? '' : defaultValue, placeholder: opts.placeholder || '' });
      const body = U.el('div', {}, [
        U.el('p', { text: message, style: 'margin:0 0 10px;color:var(--text-soft)' }),
        U.el('label', { class: 'field' }, [input])
      ]);
      const api = U.modal({
        title: opts.title || 'Input',
        body: body,
        footer: (() => {
          const f = U.el('div', { class: 'row gap', style: 'margin-left:auto' });
          f.appendChild(U.el('button', { class: 'btn btn-ghost', text: opts.cancel || 'Cancel', onclick: () => finish(null) }));
          f.appendChild(U.el('button', { class: 'btn btn-primary', text: opts.ok || 'OK', onclick: () => finish(input.value) }));
          return f;
        })(),
        onClose: () => { if (!settled) { settled = true; resolve(null); } },
        onMount: () => {
          input.focus();
          input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finish(input.value); } });
        }
      });
    });
  };

  /* ---------- file download / read ---------- */
  U.download = function (filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = U.el('a', { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  U.readFileText = function (file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
  };
  U.readFileDataURL = function (file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  };

  /* ---------- pick a file ---------- */
  U.pickFile = function (accept) {
    return new Promise((resolve) => {
      const input = U.el('input', { type: 'file', accept: accept || '' });
      input.style.display = 'none';
      document.body.appendChild(input);
      input.addEventListener('change', () => { resolve(input.files && input.files[0] || null); input.remove(); });
      input.click();
    });
  };

  /* ---------- string / color ---------- */
  U.colorFromString = function (s) {
    let h = 0; const str = String(s || '');
    for (let i = 0; i < str.length; i++) h = str.charCodeAt(i) + ((h << 5) - h);
    return 'hsl(' + (Math.abs(h) % 360) + ' 62% 45%)';
  };

  /* ---------- CSV parse/stringify (RFC 4180-ish) ---------- */
  U.parseCSV = function (text, delim) {
    const rows = []; let row = []; let field = ''; let i = 0; let inQ = false;
    const D = delim || U.detectDelimiter(text);
    text = String(text).replace(/^\uFEFF/, '');
    while (i < text.length) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { inQ = false; } }
        else field += c;
      } else {
        if (c === '"') inQ = true;
        else if (c === D) { row.push(field); field = ''; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else if (c === '\r') { /* skip */ }
        else field += c;
      }
      i++;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  };
  U.detectDelimiter = function (text) {
    const first = String(text).split(/\r?\n/).slice(0, 5).join('\n');
    const candidates = [',', ';', '\t', '|'];
    let best = ',', bestCount = -1;
    candidates.forEach(d => { const c = first.split(d).length; if (c > bestCount) { bestCount = c; best = d; } });
    return best;
  };
  U.stringifyCSV = function (rows, delim) {
    const D = delim || ',';
    const esc = (v) => { v = v == null ? '' : String(v); return /["\n\r]|,|;|\t/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return rows.map(r => r.map(esc).join(D)).join('\r\n');
  };

  /* ---------- SHA-256 (hex) for import dedupe ---------- */
  U.sha256 = async function (str) {
    const enc = new TextEncoder().encode(str);
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  };

  /* ---------- debounce ---------- */
  U.debounce = function (fn, ms) {
    let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(() => fn.apply(c, a), ms || 200); };
  };
})(window);
