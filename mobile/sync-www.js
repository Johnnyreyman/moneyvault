const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(__dirname, 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
['index.html', 'sw.js', 'manifest.webmanifest', 'css', 'js', 'icons', 'vendor'].forEach(n => fs.cpSync(path.join(root, n), path.join(out, n), { recursive: true }));
