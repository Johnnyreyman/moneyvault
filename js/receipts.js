/* ============================================================
   receipts.js — receipt capture + OCR + field extraction
   Uses Tesseract.js (Tesseract OCR compiled to WebAssembly) so it
   runs fully in the browser on Linux and Android. Files are bundled
   in vendor/ for offline use, with a CDN fallback.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const R = MV.receipts = { isBusy: false };

  R.BASE = 'vendor';
  R.CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist';

  /* ---------- load the tesseract script ---------- */
  let tesseractLoadPromise = null;
  R.loadEngine = function () {
    if (global.Tesseract) return Promise.resolve(global.Tesseract);
    if (tesseractLoadPromise) return tesseractLoadPromise;
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const trySrc = (src) => new Promise((res) => {
        const el = document.createElement('script');
        el.src = src; el.async = true;
        el.onload = () => global.Tesseract ? res(true) : res(false);
        el.onerror = () => res(false);
        document.head.appendChild(el);
      });
      trySrc(R.BASE + '/tesseract.min.js')
        .then(ok => { if (ok) return resolve(global.Tesseract); return trySrc(R.CDN + '/tesseract.min.js'); })
        .then(ok => ok ? resolve(global.Tesseract) : reject(new Error('Could not load Tesseract.js. Check your network or the vendor/ folder.')))
        .catch(reject);
    });
    return tesseractLoadPromise;
  };

  let workerPromise = null;
  R.getWorker = async function (onProgress) {
    const T = await R.loadEngine();
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      const base = await locateBase();
      const worker = await T.createWorker('eng', 1, {
        workerPath: base + '/tesseract-worker.min.js',
        corePath: base + '/tesseract-core.wasm.js',
        langPath: base + '/tessdata',
        logger: m => { if (m.status === 'recognizing text' && onProgress) onProgress(m.progress); }
      });
      await worker.setParameters({ tessedit_pageseg_mode: '6' }); // assume a single uniform block
      return worker;
    })();
    return workerPromise;
  };

  async function locateBase() {
    const tryUrls = [R.BASE, R.CDN];
    for (const u of tryUrls) {
      try {
        const r = await fetch(u + '/tesseract.min.js', { method: 'HEAD' });
        if (r.ok || r.status === 0 || (r.redirected && r.ok)) return u;
      } catch (e) { /* try next */ }
    }
    return R.BASE;
  }

  /* ---------- recognize an image File ---------- */
  R.scan = async function (file, onProgress) {
    const T = await R.loadEngine();
    const worker = await R.getWorker(onProgress);
    U.toast('Scanning receipt with OCR…', 'warn');
    const { data } = await worker.recognize(file, {}, { text: true });
    const parsed = R.extract(data.text);
    return {
      ocrText: data.text.trim(),
      merchant: parsed.merchant,
      amount: parsed.amount,
      date: parsed.date,
      confidence: data.confidence
    };
  };

  R.extract = function (text) {
    const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
    // total amount: look for obvious total keywords near a $ amount
    const moneyRe = /\$\s?([\d,]+(?:\.\d{1,2})?)|(?:^|\s)(\d{1,3}(?:,\d{3})*\.\d{2})\b/g;
    let amount = null; let amountLine = -1;
    const totalWords = /(total|balance|amount|due|grand|you owe|amt|sum|charge)/i;
    const subOnly = /sub\s?total|\b(?:before|without|pre|net)\s*(?:tax)?\b/i;
    for (let i = 0; i < lines.length; i++) {
      let m;
      const found = [];
      moneyRe.lastIndex = 0;
      while ((m = moneyRe.exec(lines[i]))) found.push({ val: U.num(m[1] || m[2]), raw: m[0] });
      if (!found.length) continue;
      const isSubtotal = subOnly.test(lines[i]);
      if (totalWords.test(lines[i]) && !isSubtotal) { amount = found[found.length - 1].val; amountLine = i; }
      else if (amount === null) { amount = found[found.length - 1].val; amountLine = i; }
    }
    // date on its own line
    let date = null;
    const dateRe = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[.\s,-]*\s?\d{1,2}[,.]?\s?\d{2,4}\b/i;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(dateRe);
      if (m) { const d = U.parseDate(m[0]); if (d) { date = U.toISO(d); break; } }
    }
    // merchant: usually first meaningful line, skip numeric/пара currency lines
    let merchant = null;
    for (let i = 0; i < 4 && i < lines.length; i++) {
      const l = lines[i];
      if (/^[\$\s]*[\d,.]+\s*$/.test(l) || /^\d+([,.]\d+)*\s*$/.test(l)) continue;
      merchant = l; break;
    }
    merchant = (merchant || 'Unknown merchant').slice(0, 120);
    return { merchant, amount, date };
  };

  /* ---------- validation of a scanned receipt ---------- */
  R.prepareScanUI = function (file) {
    return U.readFileDataURL(file);
  };
  R.imageDimensions = function (dataUrl) {
    return new Promise((res) => { const img = new Image(); img.onload = () => res({ w: img.width, h: img.height }); img.onerror = () => res(null); img.src = dataUrl; });
  };
})(window);