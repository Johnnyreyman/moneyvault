/* ============================================================
   crypto.js — encrypted, portable vault file
   Header (plaintext, like KDBX): format, version, KDF params, salt, iv
   Payload: AES-256-GCM ciphertext of the UTF-8 JSON database (base64)

   KDF: PBKDF2-HMAC-SHA256 (native WebCrypto) with high iteration count.
   The KDF/cipher names are stored in the header so future versions can
   transparently upgrade (e.g. to Argon2id) without breaking old files.
   ============================================================ */
(function (global) {
  'use strict';
  const MV = global.MV = global.MV || {};
  const C = MV.crypto = {};

  C.VAULT_FORMAT = 'MoneyVault';
  C.FORMAT_VERSION = 1;
  C.KDF = 'PBKDF2-HMAC-SHA256';
  C.CIPHER = 'AES-256-GCM';
  C.ITERATIONS = 600000;      // OWASP-aligned for PBKDF2-SHA256
  C.SALT_BYTES = 32;
  C.IV_BYTES = 12;
  C.KEY_BITS = 256;
  C.MAGIC = 'MVLT';           // file magic, stored as first field

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /* ---------- base64 <-> bytes ---------- */
  function bytesToB64(bytes) {
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const CHUNK = 0x8000;
    for (let i = 0; i < arr.length; i += CHUNK) bin += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK));
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  C.bytesToB64 = bytesToB64;
  C.b64ToBytes = b64ToBytes;

  function utf8ToB64(str) { return bytesToB64(enc.encode(str)); }
  function b64ToUtf8(b64) { return dec.decode(b64ToBytes(b64)); }
  C.utf8ToB64 = utf8ToB64;
  C.b64ToUtf8 = b64ToUtf8;

  function randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }

  /* ---------- key derivation ---------- */
  async function deriveKey(password, saltBytes, iterations, kdf) {
    if ((kdf || C.KDF) !== C.KDF) throw new Error('Unsupported KDF: ' + kdf);
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: iterations, hash: 'SHA-256' },
      baseKey, C.KEY_BITS
    );
    return crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }

  /* ---------- password strength ---------- */
  C.passwordStrength = function (pw) {
    pw = String(pw || '');
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (pw.length >= 16) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    const labels = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong', 'Excellent'];
    return { score: Math.min(score, 6), label: labels[Math.min(score, 6)] };
  };

  /* ---------- build vault object ---------- */
  // dataObj: any JSON-serializable object. name: vault display name.
  C.encryptVault = async function (dataObj, password, opts) {
    opts = opts || {};
    const salt = randomBytes(C.SALT_BYTES);
    const iv = randomBytes(C.IV_BYTES);
    const iterations = opts.iterations || C.ITERATIONS;
    const key = await deriveKey(password, salt, iterations, C.KDF);
    const now = new Date().toISOString();
    dataObj.meta = dataObj.meta || {};
    dataObj.meta.updatedAt = now;
    if (!dataObj.meta.createdAt) dataObj.meta.createdAt = now;
    const plaintext = enc.encode(JSON.stringify(dataObj));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plaintext);

    return {
      magic: C.MAGIC,
      format: C.VAULT_FORMAT,
      formatVersion: C.FORMAT_VERSION,
      app: 'MoneyVault',
      appVersion: (MV.APP_VERSION || '1.0.0'),
      header: {
        name: (dataObj.meta && dataObj.meta.name) || opts.name || 'My Finances',
        kdf: C.KDF,
        iterations: iterations,
        salt: bytesToB64(salt),
        cipher: C.CIPHER,
        iv: bytesToB64(iv),
        createdAt: now,
        updatedAt: now
      },
      payload: bytesToB64(cipherBuf)
    };
  };

  /* ---------- decrypt vault object -> dataObj ---------- */
  C.decryptVault = async function (vault, password) {
    if (!vault || typeof vault !== 'object') throw new Error('Not a valid vault file.');
    if (vault.format && vault.format !== C.VAULT_FORMAT) throw new Error('Unrecognized vault format: ' + vault.format);
    const h = vault.header || {};
    const salt = b64ToBytes(h.salt);
    const iv = b64ToBytes(h.iv);
    const key = await deriveKey(password, salt, h.iterations || C.ITERATIONS, h.kdf);
    let plainBuf;
    try {
      plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, b64ToBytes(vault.payload));
    } catch (e) {
      const err = new Error('Incorrect password or corrupted vault.');
      err.code = 'BAD_PASSWORD';
      throw err;
    }
    return JSON.parse(dec.decode(plainBuf));
  };

  C.isVaultObject = function (obj) {
    return obj && typeof obj === 'object' && obj.format === C.VAULT_FORMAT && obj.payload && obj.header;
  };

  // Serialize a vault object to human-diffable JSON text
  C.serializeVault = function (vault) {
    return JSON.stringify(vault, null, 2);
  };
  function firstJsonValueEnd(text) {
    let depth = 0, inStr = false, esc = false, started = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; started = true; continue; }
      if (ch === '{' || ch === '[') { depth++; started = true; continue; }
      if (ch === '}' || ch === ']') {
        depth--;
        if (started && depth === 0) return i + 1;
      }
    }
    return -1;
  }
  C.parseVaultText = function (text) {
    let obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      const end = firstJsonValueEnd(text);
      if (end < 0) throw e;
      obj = JSON.parse(text.slice(0, end));
      console.warn('MoneyVault: ignored trailing data after vault JSON');
    }
    if (!C.isVaultObject(obj)) throw new Error('This file is not a MoneyVault vault.');
    return obj;
  };

  /* ---------- change password (re-encrypt with new salt/iv) ---------- */
  C.reencrypt = async function (dataObj, newPassword) {
    return C.encryptVault(dataObj, newPassword, { iterations: C.ITERATIONS });
  };
})(window);
