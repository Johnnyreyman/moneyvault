/* ============================================================
   app.js — application shell: lock screen, navigation, wiring
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;
  const A = MV.app = {};

  const VIEW_TITLES = {
    dashboard: 'Dashboard', accounts: 'Accounts', ledger: 'Ledger', transactions: 'Transactions',
    budget: 'Budget', debts: 'Debt Snowball', goals: 'Savings goals', receipts: 'Receipts', categories: 'Categories', settings: 'Settings'
  };

  A.currentView = 'dashboard';
  A.currentAccount = null;

  A.init = async function () {
    wireLock();
    wireApp();
    const openInput = el('file-open-lock');
    if (openInput) openInput.setAttribute('accept', '*/*');
    if ('serviceWorker' in navigator) {
      try { navigator.serviceWorker.register('sw.js'); } catch (e) { /* dev mode */ }
    }
    // resume from device cache?
    await showRecentVaults();
    applyStoredTheme();
  };

  /* ---------------- lock screen wiring ---------------- */
  function el(id) { return document.getElementById(id); }

  function wireLock() {
    el('btn-new-vault').addEventListener('click', () => {
      enterPasswordMode(null, 'Create your vault', 'create', null);
      el('input-lock-pass').value = '';
      el('input-lock-pass2').value = '';
      el('lock-confirm-field').classList.remove('hidden');
      el('lock-hint').textContent = 'Use a long passphrase or password manager. It cannot be recovered if forgotten.';
      if (el('lock-vault-name')) { el('lock-vault-name').style.display = 'none'; }
    });
    el('btn-open-vault').addEventListener('click', async () => {
      if (window.mvDesktop && window.mvDesktop.isElectron) {
        U.toast('Opening file picker…', 'good');
        const res = await window.mvDesktop.openFile();
        if (!res) return;
        try {
          const vault = MV.crypto.parseVaultText(res.content);
          // Store pending like SyCo; only commit the path on successful unlock
          MV.store._pendingDesktopVault = {
            path: res.filePath,
            fileName: res.filePath.split(/[\\/]/).pop(),
            vault: vault
          };
          enterPasswordMode(vault, 'Unlock ' + (vault.header.name || MV.store._pendingDesktopVault.fileName), 'unlock', MV.store._pendingDesktopVault.fileName);
        } catch (e) {
          U.toast('Failed to open vault: ' + (e.message || e), 'bad');
        }
        return;
      }
      const openInput = el('file-open-lock');
      const isAndroid = /Android/i.test(navigator.userAgent);
      // Chromium browsers with the File System Access API can hold a writable
      // handle to the opened file so Lock/Save writes back to the source file.
      if (!isAndroid && typeof window.showOpenFilePicker === 'function' && openInput) {
        try {
          const res = await MV.store.pickOpenLocation();
          MV.store._pendingHandle = { handle: res.handle, fileName: res.file.name };
          enterPasswordMode(res.vault, 'Unlock ' + (res.vault.header.name || res.file.name), 'unlock', res.file.name);
          return;
        } catch (e) {
          U.toast('Could not open that file: ' + (e.message || e), 'bad');
          return;
        }
      }
      U.toast('Opening file picker… (select your .mvault file)', 'good');
      if (openInput) openInput.click();
      else el('btn-open-file-wrap').click();
    });
    el('file-open-lock').addEventListener('change', async () => {
      const file = el('file-open-lock').files && el('file-open-lock').files[0];
      el('file-open-lock').value = '';
      if (!file) {
        U.toast('No file selected', 'bad');
        return;
      }
      U.toast('Loading ' + file.name + '…', 'good');
      try {
        const text = await U.readFileText(file);
        const vault = MV.crypto.parseVaultText(text);
        enterPasswordMode(vault, 'Unlock ' + (vault.header.name || file.name), 'unlock', file.name);
      } catch (e) {
        U.toast('Failed to open vault: ' + (e.message || e), 'bad');
      }
    });
    el('btn-lock-back').addEventListener('click', () => {
      el('lock-password').classList.add('hidden');
      el('lock-start').classList.remove('hidden');
      if (MV.store._pendingDesktopVault) delete MV.store._pendingDesktopVault;
      if (MV.store.mobileContentUri) delete MV.store.mobileContentUri;  // or = null
      if (MV.store._pendingHandle) delete MV.store._pendingHandle;
    });
    el('lock-password').addEventListener('submit', async (e) => {
      e.preventDefault();
      const mode = el('lock-password').dataset.mode;
      const pw = el('input-lock-pass').value;
      el('lock-error').classList.add('hidden');
      try {
        if (mode === 'create') {
          if (pw.length < 8) { el('lock-error').textContent = 'Password must be at least 8 characters.'; el('lock-error').classList.remove('hidden'); return; }
          if (pw !== el('input-lock-pass2').value) { el('lock-error').textContent = 'Passwords do not match.'; el('lock-error').classList.remove('hidden'); return; }
          const name = (await U.prompt('Vault name:', 'My Finances', { title: 'Create your vault', ok: 'Create' })) || 'My Finances';
          U.busy(true, 'Working…');
          await MV.store.create(name, pw);
          await MV.store.saveVault();  // quietly saves to Documents/Finances/Name.mvault on desktop
        } else {
          const vault = el('lock-password').dataset.vaultObj ? JSON.parse(el('lock-password').dataset.vaultObj) : null;
          if (!vault) throw new Error('No vault selected.');
          U.busy(true, 'Working…');
          await MV.store.unlock(vault, pw);
          // Commit the desktop path on successful unlock (like SyCo sets vaultPath after decrypt)
          if (MV.store._pendingDesktopVault) {
            MV.store.desktopPath = MV.store._pendingDesktopVault.path;
            MV.store.fileName = MV.store._pendingDesktopVault.fileName;
            delete MV.store._pendingDesktopVault;
          }
          // For Android: remember content URI for direct save-back to the opened file
          if (window.__MV_OPEN_URI && !MV.store.mobileContentUri) {
            MV.store.mobileContentUri = window.__MV_OPEN_URI;
          }
          // For File System Access browsers: keep the writable handle so Lock/Save writes back to the opened file
          if (MV.store._pendingHandle) {
            MV.store.handle = MV.store._pendingHandle.handle;
            MV.store.fileName = MV.store._pendingHandle.fileName;
            delete MV.store._pendingHandle;
          }
        }
        U.busy(false);
        A.enterApp();
      } catch (err) {
        U.busy(false);
        el('lock-error').textContent = err.code === 'BAD_PASSWORD' ? 'Incorrect password.' : (err.message || 'Could not open vault.');
        el('lock-error').classList.remove('hidden');
        if (MV.store._pendingDesktopVault) delete MV.store._pendingDesktopVault;
        if (MV.store.mobileContentUri) MV.store.mobileContentUri = null;
        if (MV.store._pendingHandle) delete MV.store._pendingHandle;
      }
    });

    function isMobileOpen() {
      return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
    }

    function processVaultOpen(text, uri) {
      if (!text) return;
      // Remember the content URI for "save back to the exact file" on Android
      if (uri && isMobileOpen()) {
        MV.store.mobileContentUri = uri;
      }
      try {
        const vault = MV.crypto.parseVaultText(text);
        // switch to password entry if on lock start
        const start = el('lock-start');
        if (start && !start.classList.contains('hidden')) {
          enterPasswordMode(vault, 'Unlock ' + (vault.header.name || 'vault'), 'unlock', 'opened file');
        } else {
          // if already in app or other state, try unlock directly? but for safety just set
          el('lock-password').dataset.vaultObj = JSON.stringify(vault);
          el('lock-password').dataset.mode = 'unlock';
          // user may need to navigate back to lock, but for now toast
          U.toast('Vault file received. Use Open existing if needed.', 'good');
        }
      } catch (e) { U.toast('Failed to open vault file: ' + e.message, 'bad'); }
    }

    // Handle incoming .mvault from Android intent (open with)
    document.addEventListener('mvault-file-open', (ev) => {
      let text = ev.detail;
      let uri = null;
      if (text && typeof text === 'object') {
        uri = text.uri || window.__MV_OPEN_URI;
        text = text.text || text;
      } else {
        text = text || window.__MV_OPEN_VAULT;
        uri = window.__MV_OPEN_URI;
      }
      if (!text) return;
      processVaultOpen(text, uri);
      if (window.mvAndroid && typeof window.mvAndroid.clearPendingVault === 'function') window.mvAndroid.clearPendingVault();
    });

    // Cold-start safety: intent data can reach the page before event listeners are
    // ready (and the one-shot fallback races the load), so poll the Java-side
    // pending vault instead of trusting globals/events alone.
    function processPendingOpen() {
      if (window.__MV_OPEN_VAULT) {
        processVaultOpen(window.__MV_OPEN_VAULT, window.__MV_OPEN_URI);
        window.__MV_OPEN_VAULT = null;
        window.__MV_OPEN_URI = null;
        if (window.mvAndroid && typeof window.mvAndroid.clearPendingVault === 'function') window.mvAndroid.clearPendingVault();
        clearInterval(pendingOpenTimer);
        return;
      }
      if (window.mvAndroid && typeof window.mvAndroid.takePendingVault === 'function') {
        try {
          const raw = window.mvAndroid.takePendingVault();
          if (raw) {
            const p = JSON.parse(raw);
            if (p && p.text) {
              processVaultOpen(p.text, p.uri || null);
              if (window.mvAndroid.clearPendingVault) window.mvAndroid.clearPendingVault();
              clearInterval(pendingOpenTimer);
            }
          }
        } catch (e) {}
      }
    }
    const pendingOpenTimer = setInterval(processPendingOpen, 400);
  }

  async function showRecentVaults() {
    const sess = await MV.store.cachedSession();
    const cached = await MV.store.cachedVault();
    const host = el('recent-vaults');
    if (!host) return;
    if (cached && MV.crypto.isVaultObject(cached)) {
      host.classList.remove('hidden');
      host.replaceChildren(
        U.el('div', { class: 'card pad-sm', style: 'margin-bottom:12px' }, [
          U.el('div', { style: 'font-weight:600', text: cached.header.name || 'Recent vault' }),
          U.el('div', { class: 'fine muted mb', text: sess && sess.fileName ? sess.fileName : 'Cached on this device' }),
          U.el('button', { class: 'btn btn-sm btn-block', text: 'Open recent vault', onclick: () => {
            enterPasswordMode(cached, 'Unlock ' + (cached.header.name || 'your vault'), 'unlock', sess && sess.fileName);
          } })
        ])
      );
      return;
    }
    host.classList.add('hidden');
  }

  function enterPasswordMode(vault, title, mode, fileName) {
    const p = el('lock-password');
    p.dataset.mode = mode;
    p.dataset.vaultObj = vault ? JSON.stringify(vault) : '';
    el('lock-start').classList.add('hidden');
    p.classList.remove('hidden');
    el('lock-vault-name').textContent = title + (fileName ? '  (' + fileName + ')' : '');
    el('lock-vault-name').style.display = 'inherit';
    if (mode === 'unlock') el('lock-confirm-field').classList.add('hidden');
    const hint = vault ? 'Master password protects ' + (vault.header ? vault.header.name : 'this vault') + '.' : '';
    el('lock-hint').textContent = hint || '';
    el('input-lock-pass').setAttribute('autocomplete', mode === 'create' ? 'new-password' : 'current-password');
    el('input-lock-pass').focus();
  }

  /* ---------------- app wiring ---------------- */
  function wireApp() {
    document.querySelectorAll('.nav-item').forEach(btn => {
      btn.addEventListener('click', () => A.nav(btn.dataset.view));
    });
    el('btn-lock-now').addEventListener('click', () => A.lock());
    el('btn-menu').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
    el('btn-quick-add').addEventListener('click', () => {
      const d = MV.store.data;
      MV.ledger.txModal({ accountId: d.accounts[0] && d.accounts[0].id });
    });
    // close sidebar when nav chosen on mobile
    document.addEventListener('click', (e) => { if (e.target.closest('.nav-item')) document.getElementById('sidebar').classList.remove('open'); });
    MV.store.onChange(() => { /* views already re-render themselves or store is silent */ });
  }

  /* ---------------- navigation ----------------
     MV.app.nav(view, param)
  */
  A.nav = function (view, param, opts) {
    opts = opts || {};
    A.currentView = view;
    A.currentAccount = view === 'ledger' ? param : null;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'ledger') {
      document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === 'accounts'));
    }
    document.getElementById('view-title').textContent = (param && view === 'ledger' ? Mname(param) : (VIEW_TITLES[view] || 'MoneyVault'));
    const host = document.getElementById('view');
    if (MV.bills && MV.store.data) {
      const synced = MV.bills.syncDue(MV.store.data, U.todayISO());
      if (synced.added.length) U.toast('Added ' + synced.added.length + ' due bill' + (synced.added.length === 1 ? '' : 's') + ' to your ledger', 'good', 4500);
    }
    if (view === 'dashboard') MV.dashboard.render(host);
    else if (view === 'accounts') MV.ledger.renderAccounts(host);
    else if (view === 'ledger') MV.ledger.renderLedger(host, param);
    else if (view === 'transactions') MV.views.renderTransactions(host);
    else if (view === 'budget') MV.budget.render(host);
    else if (view === 'debts') MV.debts.render(host);
    else if (view === 'goals') MV.goals.render(host);
    else if (view === 'receipts') MV.views.renderReceipts(host);
    else if (view === 'categories') MV.views.renderCategories(host);
    else if (view === 'settings') MV.views.renderSettings(host);
    if (opts.scroll !== false) window.scrollTo(0, 0);
  };

  function Mname(acctId) {
    if (!MV.store.data) return 'Ledger';
    const a = MV.model.account(MV.store.data, acctId);
    return a ? a.name : 'Ledger';
  }

  A.rerender = function () {
    A.nav(A.currentView, A.currentAccount, { scroll: false });
  };

  /* ---------------- enter / lock ---------------- */
  A.enterApp = async function () {
    document.getElementById('lockscreen').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    applyStoredTheme();
    A.nav('dashboard');
    if (MV.store.data && !MV.store.data.meta.wizardComplete) {
      setTimeout(() => {
        MV.wizard.show(MV.store.data, {
          vaultName: MV.store.data.meta.name,
          onFinish: () => {
            MV.store.emit();
            U.toast('Welcome! Your vault is ready.', 'good');
            if (!MV.store.data.accounts.length) U.toast('Tip: add accounts or import a CSV in Accounts.', 'warn');
            A.nav('dashboard');
          }
        });
      }, 200);
    }
  };

  A.lock = async function () {
    await MV.store.lock();
    document.getElementById('app').classList.add('hidden');
    const ls = document.getElementById('lockscreen');
    ls.classList.remove('hidden');
    document.getElementById('lock-password').classList.add('hidden');
    document.getElementById('lock-start').classList.remove('hidden');
    location.hash = '';
    await showRecentVaults();
  };

  function applyStoredTheme() {
    const t = MV.store.data && (MV.store.data.settings.theme || 'light');
    const isDark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  }

  window.addEventListener('beforeunload', () => { MV.store.autosave(); });

  document.addEventListener('DOMContentLoaded', () => A.init());
})(window);