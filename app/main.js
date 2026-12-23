const { app, BrowserWindow, shell, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const { URL } = require('url');

const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.wasm': 'application/wasm', '.gz': 'application/gzip',
  '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain', '.woff2': 'font/woff2'
};

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://internal').pathname); }
  catch { res.writeHead(400); res.end(); return; }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.normalize(path.join(ROOT, pathname.startsWith('/') ? pathname.slice(1) : pathname));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  try {
    const data = await fsp.readFile(filePath);
    const headers = { 'Content-Type': mimeFor(filePath), 'Content-Length': data.length };
    if (path.extname(filePath).toLowerCase() === '.js') {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    res.writeHead(200, headers);
    res.end(data);
  } catch (err) {
    res.writeHead(404); res.end('Not found');
  }
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  const ORIGIN_PREFIX = 'http://127.0.0.1:';
  // Stable port so the page origin (and its IndexedDB vault cache) survives restarts.
  const FIXED_PORT = 47821;

  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(() => {
    // Create window immediately to avoid blank/dark screen while server starts
    win = new BrowserWindow({
      width: 1360, height: 860, minWidth: 900, minHeight: 600,
      title: 'MoneyVault',
      icon: path.join(ROOT, 'icons', 'icon.png'),
      backgroundColor: '#0b1220',
      autoHideMenuBar: true,
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') }
    });
    win.setMenuBarVisibility(false);
    win.on('page-title-updated', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });

    // Error logging so blank screen is diagnosable
    win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
      console.error('did-fail-load', errorCode, errorDescription, validatedURL);
    });
    win.webContents.on('did-finish-load', () => {
      console.log('did-finish-load: renderer content ready');
    });

    // Desktop menu
    const template = [
      {
        label: 'File',
        submenu: [
          {
            label: 'Open vault...',
            accelerator: 'CmdOrCtrl+O',
            click: () => {
              if (win) {
                win.webContents.executeJavaScript(`
                  const btn = document.getElementById('btn-open-vault');
                  if (btn) btn.click();
                `).catch(() => {});
              }
            }
          },
          { type: 'separator' },
          { role: 'quit' }
        ]
      }
    ];
    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);

    // Use listen callback for reliable 'ready' timing (more robust than once('listening'))
    server.listen(FIXED_PORT, '127.0.0.1', () => {
      const addr = server.address();
      const origin = ORIGIN_PREFIX + (addr ? addr.port : FIXED_PORT);
      win.loadURL(origin + '/index.html');
      win.webContents.on('will-navigate', (e, url) => {
        if (!url.startsWith(origin)) e.preventDefault();
      });
      win.once('ready-to-show', () => win.show());
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log('Port in use, retrying...');
        setTimeout(() => server.listen(FIXED_PORT, '127.0.0.1'), 500);
      } else {
        console.error('Server error:', err);
      }
    });
  });

  app.on('window-all-closed', () => { if (server.listening) server.close(); app.quit(); });
}

ipcMain.handle('mv-choose-save-file', async (event, suggestedName) => {
  const result = await dialog.showSaveDialog({
    title: 'Save MoneyVault file',
    defaultPath: suggestedName,
    filters: [{ name: 'MoneyVault', extensions: ['mvault'] }]
  });
  if (result.canceled) return null;
  return result.filePath;
});

const writeChains = new Map();

async function writeFileAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`);
  let fh = null;
  try {
    fh = await fsp.open(tmp, 'w');
    await fh.writeFile(data, 'utf8');
    await fh.sync();
    await fh.close();
    fh = null;
    try {
      await fsp.rename(tmp, filePath);
    } catch (err) {
      if (err && (err.code === 'EEXIST' || err.code === 'EPERM')) {
        await fsp.rm(filePath, { force: true });
        await fsp.rename(tmp, filePath);
      } else {
        throw err;
      }
    }
  } finally {
    if (fh) { try { await fh.close(); } catch (e) {} }
    try { await fsp.rm(tmp, { force: true }); } catch (e) {}
  }
}

function enqueueWrite(filePath, data) {
  const key = path.resolve(filePath);
  const prev = writeChains.get(key) || Promise.resolve();
  const next = prev.then(() => writeFileAtomic(filePath, data), () => writeFileAtomic(filePath, data));
  writeChains.set(key, next);
  next.finally(() => {
    if (writeChains.get(key) === next) writeChains.delete(key);
  }).catch(() => {});
  return next;
}

ipcMain.handle('mv-save-file', async (event, filePath, data) => {
  if (!filePath) return false;
  await enqueueWrite(filePath, data);
  return true;
});

ipcMain.handle('mv-open-file', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Open MoneyVault file',
    filters: [{ name: 'MoneyVault', extensions: ['mvault', 'json'] }],
    properties: ['openFile']
  });
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  const content = await fsp.readFile(filePath, 'utf8');
  return { filePath, content };
});

ipcMain.handle('mv-get-default-vault-path', async (event, name) => {
  const docs = app.getPath('documents');
  const dir = path.join(docs, 'Finances');
  const safe = String(name || 'MyFinances').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'MyFinances';
  return path.join(dir, safe + '.mvault');
});
