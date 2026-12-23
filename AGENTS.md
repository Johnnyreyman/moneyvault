# MoneyVault — project instructions for Claude Code / opencode

Local-first, encrypted personal finance app. Vanilla JS + no build step. Served as static files (any `python -m http.server` works).

## Conventions
- **No framework, no bundler, no comments unless asked.** Plain ES2017+ browser JS, single increment-based DOM helpers in `js/util.js`.
- **Modules** are attached to the global `MV.*` namespace (see `js/util.js` loader). New logic goes in a new `js/*.js` file and must be listed in `index.html` script tags **and** in `js/util.js` if it needs the test harness.
- Cryptography: AES-256-GCM via WebCrypto, PBKDF2-HMAC-SHA256 (600k iterations), vault serialized as `JSON {magic:"MVLT", header, payload}` in `js/crypto.js`.
- Data shape: `js/model.js` — `defaultData(name)`, transactions carry `amount` (signed), `cleared: 'cleared'|'uncleared'|'reconciled'`, optional `transferAccountId`.
- UI: single-page app with `<nav>` + views rendered into `#content`; hidden overlays via `.modal`, `.lock-pane`, `#wizard` using `hidden` class.
- Money formatting: `U.num`/`U.money` in `js/util.js`; always store numbers, format at render.
- OCR: `js/receipts.js` uses vendored **offline** Tesseract.js in `vendor/` (no CDN). Traineddata lives in `vendor/tessdata/`. Do not point worker/core/lang paths at a CDN.

## Tests (must pass before finishing a task)
- Unit (no browser): `node test/run.js`
- Playwright UI smoke: `~/miniforge3/bin/python3 test/ui_smoke.py` (from repo root)
- Playwright full integration (vault round-trip, CSV import, cross-tab sync, file-open): `~/miniforge3/bin/python3 test/integration.py`
- Playwright OCR (scans `test/data/receipt.png`, asserts merchant/amount/date): `~/miniforge3/bin/python3 test/ocr.py`
- All suites must be green; JS console/page errors fail the Python suites.

## Gotchas
- Playwright tests target inputs first; hidden wizard/duplicate `id`s break `#id` selectors — scope with `.modal #id`. If adding new modal inputs, avoid reusing ids that exist elsewhere in the DOM.
- Editing `js/*.js` requires re-running the Python suites (they load the real files over http).
- Keep everything offline-capable (service worker caches first load).