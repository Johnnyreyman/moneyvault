# MoneyVault

MoneyVault is a private, encrypted personal finance manager focused on local ownership of your data.

## What it does

- **Encrypted vault** — your data is stored in a single encrypted vault file (AES-256-GCM).
- **Master password unlock** — create a new vault or open an existing vault file.
- **Local-first / portable** — save the vault file anywhere (Dropbox, Google Drive, Nextcloud, or any folder) to sync between devices.
- **Personal finance workspace** — views for:
  - Dashboard
  - Accounts
  - Transactions
  - Budget
  - Debts
  - Goals
  - Receipts
  - Categories
  - Settings
- **Receipt capture/scanning support** (project includes receipt/OCR-related code).
- **Web/PWA app** — runs in the browser; mobile packaging source is included.

## Screenshots

| Lock screen | Dashboard shell |
|---|---|
| ![MoneyVault lock screen](screenshots/moneyvault-lockscreen.png) | ![MoneyVault dashboard](screenshots/moneyvault-dashboard.png) |

| Budget | Debts | Goals |
|---|---|---|
| ![MoneyVault budget](screenshots/moneyvault-budget.png) | ![MoneyVault debts](screenshots/moneyvault-debts.png) | ![MoneyVault goals](screenshots/moneyvault-goals.png) |

## Run locally (web)

This is a static web app. Serve the project directory with any static file server, for example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Project layout

- `index.html`, `css/`, `js/` — main web app
- `app/` — desktop/Electron packaging source
- `mobile/` — mobile/Capacitor packaging source
- `icons/`, `manifest.webmanifest`, `sw.js` — PWA assets

## Notes

- Build artifacts/binaries are intentionally excluded from git.
- The vault file is encrypted locally; do not commit real vault files.

## License

See repository history / project files for license details.
