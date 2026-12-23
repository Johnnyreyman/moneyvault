  /* ============================================================
    store.js — application state, encryption lifecycle, file I/O
    Desktop (Electron) + Android use direct file writes (modeled on SyCo):
      - desktopPath / mobileSafUri / mobileContentUri = defined location
      - On Android: one-time SAF folder picker (no broad permission), then quiet writes of Name.mvault directly into the chosen folder.
        Falls back to exact opened URI when available.
      - saveVault() quietly writes the full encrypted vault
      - lock() calls saveVault() then clears (like SyCo)

    Other sinks for web:
      1. File System Access API (Chromium)
      2. Download / Upload
      3. IndexedDB cache
    ============================================================ */

(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const U = MV.util;

  const S = MV.store = {
    data: null,          // decrypted database object (in memory only)
    vault: null,         // current encrypted vault object
    handle: null,        // File System Access handle when writing in place
    desktopPath: null,   // direct file path for Electron desktop
    mobileSafUri: null,  // SAF tree URI from one-time folder picker for quiet default saves
    mobileContentUri: null, // content:// URI from Android "Open with" for exact save-back
    fileName: null,
    isDirty: false,
    listeners: [],
    locked: true
  };

  S.onChange = function (fn) { S.listeners.push(fn); };
  S.emit = function () {
    S.isDirty = true; S.pendSave();
    S.listeners.slice().forEach(fn => { try { fn(); } catch (e) {} });
    if (global.MV && global.MV.app && typeof global.MV.app.rerender === 'function') {
      try { global.MV.app.rerender(); } catch (e) { console.error(e); }
    }
  };
  S.touch = function () { S.emit(); };

  /* ---------------- dirty/save bookkeeping ---------------- */
  let saveTimer = null;
  S.pendSave = function () {
    clearTimeout(saveTimer);
    refreshMobileTargets();
    const isMobileTarget = isMobile() && (S.mobileContentUri || S.mobileSafUri);
    const delay = isMobileTarget ? 50 : 600;  // auto-save almost every change on mobile when we have a target file/URI
    saveTimer = setTimeout(() => {
      if (isMobileTarget) {
        S.saveVault().catch(() => {});
      } else {
        S.autosave();
      }
    }, delay);
    const el = document.getElementById('save-indicator');
    if (el) { el.textContent = 'Unsaved'; el.classList.add('dirty'); }
  };

  S.markSaved = function () {
    const el = document.getElementById('save-indicator');
    if (el) { el.textContent = 'Saved'; el.classList.remove('dirty'); }
  };

  /* ---------------- encryption helpers ---------------- */
  S.ensureEncrypted = async function () {
    if (!S.data) throw new Error('No database open.');
    S.vault = await MV.crypto.encryptVault(U.deepClone(S.data), S.password);
    return S.vault;
  };

  /* ---------------- VAULT SAVE (modeled directly after SyCo Business Suite) ----------------
     saveVault() is the single function that:
       - re-encrypts current data
       - if desktop and no desktopPath: quietly auto to Documents/Finances/VaultName.mvault
       - if desktopPath set (from open or default): ALWAYS writes the full serialized encrypted vault directly
       - on desktop this respects "the location the file was opened from" or the standard quiet default
     lock() calls saveVault() then clears path (like SyCo).
     create on desktop calls saveVault() to quietly save under default.
     Explicit "Save to a cloud folder" uses chooseLocation which sets path + delegates.
  */

  let saveChain = Promise.resolve();
  function enqueueSave(fn) {
    const p = saveChain.then(fn, fn);
    saveChain = p.catch(() => {});
    return p;
  }

  S.saveVault = function () {
    return enqueueSave(saveVaultNow);
  };

  async function saveVaultNow() {
    if (!S.data || !S.password) return;
    refreshMobileTargets();
    await S.ensureEncrypted();
    await writeCache();
    const serialized = MV.crypto.serializeVault(S.vault);

    if (isDesktop()) {
      if (!S.desktopPath) {
        // quietly default to Documents/Finances/VaultName.mvault
        const defPath = await getDefaultDesktopPath(S.vault && S.vault.header && S.vault.header.name);
        if (defPath) {
          S.desktopPath = defPath;
          S.fileName = defPath.split(/[\\/]/).pop();
        }
      }
      if (S.desktopPath) {
        await window.mvDesktop.saveFile(S.desktopPath, serialized);
        S.markSaved();
        return;
      }
    } else if (isMobile()) {
      // Prefer exact content URI from "Open with" (passed by Android) for "save back to the opened file"
      if (S.mobileContentUri && window.mvAndroid && window.mvAndroid.writeVaultToUri) {
        const ok = window.mvAndroid.writeVaultToUri(S.mobileContentUri, serialized);
        if (ok) {
          S.markSaved();
          U.toast('Vault saved back to original file', 'good');
          return;
        }
      }

      // Fallback: one-time SAF folder picker for quiet saves to chosen base folder (e.g. Documents)
      // After picking, we write VaultName.mvault directly into it (no subfolder).
      if (S.mobileSafUri && window.mvAndroid && window.mvAndroid.writeToSafTree) {
        const name = S.fileName || safeName(S.vault && S.vault.header && S.vault.header.name) + '.mvault';
        const relPath = name;
        const ok = window.mvAndroid.writeToSafTree(S.mobileSafUri, relPath, serialized);
        if (ok) {
          S.markSaved();
          U.toast('Vault saved quietly to chosen folder', 'good');
          return;
        }
      }

      // No saved folder yet - trigger one-time SAF picker (no broad permission needed)
      if (window.mvAndroid && window.mvAndroid.requestSafFolder) {
        window.mvAndroid.requestSafFolder();
        U.toast('Pick a folder once (e.g. Documents or a cloud folder) for quiet future saves. Then Lock/Save again.', 'good', 8000);
        await S.downloadVault(); // fallback this time
        return;
      }
    }

    if (S.handle && 'createWritable' in S.handle) {
      await writeHandle(S.handle, S.vault);
      S.markSaved();
      return;
    }
    await S.downloadVault();
  }

  S.autosave = async function () {
    if (!S.data || S.locked || !S.password) return;
    try {
      const hasTarget = S.handle || (isDesktop() && S.desktopPath) || (isMobile() && (S.mobileContentUri || S.mobileSafUri));
      if (hasTarget) {
        await S.saveVault();
      } else {
        await S.ensureEncrypted();
        await writeCache();
      }
      S.markSaved();
    } catch (e) {
      console.error('autosave failed', e);
      U.toast('Autosave to file failed: ' + e.message, 'warn', 4000);
    }
  };


  // Downloads a fresh copy of the vault for the user to place in their cloud
  S.downloadVault = async function () {
    await S.ensureEncrypted();
    const name = S.fileName || safeName(S.vault.header.name) + '.mvault';
    U.download(name, MV.crypto.serializeVault(S.vault), 'application/json');
    return name;
  };

  function safeName(n) { return String(n || 'MyFinances').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyFinances'; }

  /* ---------------- File System Access ---------------- */
  function isDesktop() { return !!(window.mvDesktop && window.mvDesktop.isElectron); }
  function fsSupported() { return isDesktop() || typeof global.showOpenFilePicker === 'function'; }

  async function getDefaultDesktopPath(name) {
    if (!isDesktop() || !window.mvDesktop.getDefaultVaultPath) return null;
    return await window.mvDesktop.getDefaultVaultPath(name || S.fileName || 'MyFinances');
  }

  function isMobile() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }

  // Pull persisted native targets lazily. The startup push from Java can fire
  // before MV.store exists, so re-query the Saved SAF folder URI on demand.
  function refreshMobileTargets() {
    if (!isMobile()) return;
    if (!S.mobileSafUri && window.mvAndroid && typeof window.mvAndroid.getSafTreeUri === 'function') {
      try { S.mobileSafUri = window.mvAndroid.getSafTreeUri() || null; } catch (e) {}
    }
  }

  async function getDefaultMobilePath(name) {
    if (!isMobile()) return null;
    const safe = safeName(name || S.fileName || 'MyFinances');
    return `Finances/${safe}.mvault`;
  }

  async function writeMobileFile(relPath, data) {
    if (!isMobile() || !window.Capacitor || !window.Capacitor.Plugins) return false;
    const FS = window.Capacitor.Plugins.Filesystem;
    if (!FS) return false;
    try {
      await FS.writeFile({
        path: relPath,
        data: data,
        directory: 'DOCUMENTS',   // Capacitor Directory.Documents
        encoding: 'utf8'
      });
      return true;
    } catch (e) {
      console.warn('Mobile quiet write failed (permission?)', e);
      return false;
    }
  }

  async function writeMobileContentUri(uri, data) {
    if (!isMobile() || !uri || !window.mvAndroid) return false;
    try {
      // The bridge is synchronous in Java but we treat it async here
      const success = window.mvAndroid.writeVaultToUri(uri, data);
      return !!success;
    } catch (e) {
      console.warn('Failed to write back to content URI', e);
      return false;
    }
  }

  async function writeHandle(handle, vault) {
    const w = await handle.createWritable();
    await w.write(MV.crypto.serializeVault(vault));
    await w.close();
  }

  S.chooseLocation = async function () {
    if (isDesktop()) {
      // Always let user pick (like "Save as"), then delegate to saveVault which will write
      // to the newly chosen path
      const name = S.fileName || safeName(S.vault.header.name) + '.mvault';
      const filePath = await window.mvDesktop.chooseSaveFile(name);
      if (!filePath) return { viaDownload: true, name: name };
      S.desktopPath = filePath;
      S.fileName = filePath.split(/[\\/]/).pop();
      await S.saveVault();  // now path is set, will just encrypt+write (SyCo style)
      return { viaDownload: false, path: filePath };
    }
    if (!fsSupported()) {
      const name = S.fileName || safeName(S.vault.header.name) + '.mvault';
      await S.downloadVault();
      return { viaDownload: true, name: name };
    }
    const handle = await global.showSaveFilePicker({ suggestedName: safeName(S.vault.header.name) + '.mvault', types: [{ description: 'MoneyVault file', accept: { 'application/json': ['.mvault'] } }] });
    await enqueueSave(async () => {
      await S.ensureEncrypted();
      await writeHandle(handle, S.vault);
    });
    S.handle = handle;
    S.fileName = handle.name;
    localStorage.setItem('mv-file-name', handle.name);
    return { viaDownload: false, handle: handle };
  };

  S.syncToHandle = function () {
    return enqueueSave(syncToHandleNow);
  };

  async function syncToHandleNow() {
    if (!S.handle) throw new Error('No open file handle.');
    await S.ensureEncrypted();
    await writeHandle(S.handle, S.vault);
    S.markSaved();
  }

  S.pickOpenLocation = async function () {
    if (!fsSupported()) throw new Error('Not supported');
    const [handle] = await global.showOpenFilePicker({ types: [{ description: 'MoneyVault file', accept: { 'application/json': ['.mvault', '.json'] } }] });
    const file = await handle.getFile();
    const text = await U.readFileText(file);
    const vault = MV.crypto.parseVaultText(text);
    return { handle: handle, file: file, vault: vault };
  };

  /* ---------------- IndexedDB cache ---------------- */
  function db() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('moneyvault', 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('kv'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbSet(key, val) {
    try { const d = await db(); return new Promise((res, rej) => { const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').put(JSON.stringify(val), key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (e) { /* ignore */ }
  }
  async function idbGet(key) {
    try {
      const d = await db();
      const val = await new Promise((res, rej) => { const tx = d.transaction('kv'); const r = tx.objectStore('kv').get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      return val ? JSON.parse(val) : null;
    } catch (e) { return null; }
  }
  async function writeCache() {
    if (!S.vault || !S.data) return;
    await idbSet('vault', S.vault);
    await idbSet('session', { fileName: S.fileName, name: S.vault.header.name, updatedAt: S.data.meta.updatedAt });
  }
  S.cachedVault = () => idbGet('vault');
  S.cachedSession = () => idbGet('session');
  // wipe cache when password changes/lock to prevent stored ciphertext confusion
  S.clearCache = async () => { await idbSet('vault', null); await idbSet('session', null); };

  /* ---------------- open/create flow ---------------- */
  S.create = async function (name, password) {
    S.data = MV.model.sanitizeData(MV.model.defaultData(name));
    S.password = password;
    S.vault = await MV.crypto.encryptVault(U.deepClone(S.data), password);
    S.fileName = safeName(name) + '.mvault';
    S.locked = false;
    S.isDirty = true;
    S.markSaved();
    return S.vault;
  };

  S.unlock = async function (vault, password) {
    const data = await MV.crypto.decryptVault(vault, password);
    S.vault = vault;
    S.data = MV.model.sanitizeData(data);
    S.password = password;
    S.handle = null;
    S.fileName = S.fileName || safeName(vault.header.name) + '.mvault';
    S.locked = false;
    S.isDirty = false;
    await writeCache();
    return data;
  };

  S.changePassword = async function (newPassword) {
    S.vault = await MV.crypto.reencrypt(U.deepClone(S.data), newPassword);
    S.password = newPassword;
    await S.autosave();
  };

  S.lock = async function () {
    let savedPath = null;
    if (S.data) {
      if (isDesktop() && S.desktopPath) savedPath = S.desktopPath;
      else if (isMobile() && S.mobileSafUri) savedPath = 'chosen SAF folder';
      await S.saveVault();
    }
    if (isDesktop()) S.desktopPath = null;
    if (isMobile()) {
      S.mobileSafUri = null;
      S.mobileContentUri = null;
    }
    S.data = null; S.vault = null; S.password = null; S.handle = null;
    S.locked = true; S.isDirty = false;
    if (savedPath) U.toast('Vault saved to ' + savedPath, 'good');
  };

  /* ---------------- generic save/open bridge used by UI ---------------- */
  // If we already hold a writable handle, write in place; else download.
  S.saveCurrent = async function () {
    if (isDesktop() && S.desktopPath) {
      await S.saveVault();
      U.toast('Vault saved to ' + S.desktopPath, 'good');
      return { method: 'desktop' };
    }
    if (isMobile() && S.mobileContentUri) {
      await S.saveVault();
      U.toast('Vault saved back to original file', 'good');
      return { method: 'mobile-uri' };
    }
    if (isMobile() && S.mobileSafUri) {
      await S.saveVault();
      U.toast('Vault saved quietly to chosen folder', 'good');
      return { method: 'mobile-saf' };
    }
    if (S.handle && 'createWritable' in S.handle) {
      await S.syncToHandle();
      U.toast('Vault saved to ' + S.handle.name, 'good');
      return { method: 'handle' };
    }
    const name = await S.downloadVault();
    U.toast('Vault downloaded: ' + name + '. Put it in your cloud folder to sync.', 'good', 4500);
    return { method: 'download', name: name };
  };
})(window);