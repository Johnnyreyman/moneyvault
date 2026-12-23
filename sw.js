/* MoneyVault service worker — offline-first caching */
const CACHE = 'moneyvault-v9';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/util.js', './js/crypto.js', './js/model.js', './js/bills.js', './js/splits.js', './js/store.js',
  './js/csv.js', './js/receipts.js', './js/wizard.js', './js/ledger.js',
  './js/budget.js', './js/debts.js', './js/goals.js', './js/importexport.js', './js/dashboard.js', './js/views.js', './js/app.js',
  './icons/icon.svg', './icons/icon-maskable.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // runtime cache for OCR assets so the engine works offline after first use
  if (url.pathname.includes('/tesseract') || url.pathname.includes('/tessdata') || url.pathname.includes('/@tesseract')) {
    e.respondWith(caches.open(CACHE).then(async (cache) => {
      try {
        const cached = await cache.match(e.request);
        if (cached) return cached;
        const net = await fetch(e.request);
        if (net.ok) cache.put(e.request, net.clone());
        return net;
      } catch (err) { return cached || caches.match('./index.html'); }
    }));
    return;
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('./index.html')));
    return;
  }
  // For JS, always prefer network (so code changes are immediate in Electron/desktop)
  if (url.pathname.endsWith('.js')) {
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then(m => m || fetch(e.request)));
});