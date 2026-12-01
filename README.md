# Budget

A self-hosted personal budgeting web app backed by SQLite. Track transactions, monthly & annual budgets with cumulative rollover, income, refund linking, projects, spending analytics, CSV statement import, and optional manual bank sync via Plaid.

Single-user by design — you host it on your own machine, and all financial data stays local in a single SQLite file.

---

## Features

- **Overview & Spending Analysis** — Monthly spending breakdown, category charts, trends, and shared time filters (This Month, Past 90 Days, YTD, Custom Range).
- **Budgets & Income** — Monthly and annual budgets anchored to January 1, toggleable cumulative incoming rollover, dedicated Income summary section, unbudgeted YTD tracking, and 7-month interactive history charts.
- **Accounts & Charts** — Per-account 6-month spending bar chart and interactive category donut chart, credit-card Spending YTD, archive/disable controls, and manual bank sync.
- **Refund Linking** — Pair refund inflows one-to-one with original charges so matched pairs offset cleanly and are excluded from spending and budget totals.
- **Projects** — Group transactions into trips or projects with custom emojis, category breakdowns, and optional target budget attribution.
- **Categories & Merchant Rules** — Built-in and custom categories plus merchant categorization rules.
- **Manual Bank Sync (Optional)** — Connect banks with your own [Plaid](https://dashboard.plaid.com) API keys. Zero polling or background auto-sync; supports Update Mode for 2FA re-auth without consuming extra Item quota.
- **CSV Statement Import** — Upload, paste, or auto-scan statement CSVs from a Downloads folder with idempotent deduplication.

---

## Tech Stack

- **Backend:** Node.js 20+ / Express / SQLite (`better-sqlite3`)
- **Frontend:** React 18 / Vite / Tailwind CSS
- **Bank Sync (Optional):** Plaid Node SDK + `react-plaid-link`

---

## Quick Start on a New Machine

Clone the repository first:

```bash
git clone https://github.com/sudojimmy/budget.git
cd budget
cp .env.example .env
```

> **Note:** Bank sync is optional. If you leave `PLAID_*` blank in `.env`, the app works right away with manual accounts and CSV imports.

### Option A: Run with Docker Compose (Recommended)

```bash
# Build and start in the background (default http://localhost:3000)
docker compose up -d --build

# View logs
docker compose logs -f

# Restart after editing .env or certs
docker compose restart

# Stop
docker compose down
```

If you want to enable local HTTPS (`./certs`) or auto-import CSVs from `~/Downloads`, uncomment the optional volume mounts in `docker-compose.yml` before running `docker compose up -d`.

### Option B: Run with `docker build` & `docker run`

```bash
# 1. Build the image
docker build -t budget-app .

# 2. Create local data directory (holds budget.db)
mkdir -p "$(pwd)/data"

# 3. Run the container (basic HTTP on port 3000)
docker run -d \
  --name budget-app \
  --restart unless-stopped \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e PORT=3000 \
  -e DATA_DIR=/app/data \
  --env-file "$(pwd)/.env" \
  -v "$(pwd)/data:/app/data" \
  budget-app
```

If you also use **local HTTPS certificates** (`./certs/key.pem` & `./certs/cert.pem`) and/or **Sync from Downloads** (`~/Downloads`):

```bash
docker run -d \
  --name budget-app \
  --restart unless-stopped \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e PORT=3000 \
  -e DATA_DIR=/app/data \
  -e DOWNLOADS_DIR=/downloads \
  --env-file "$(pwd)/.env" \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/certs:/app/certs:ro" \
  -v "${HOME}/Downloads:/downloads:ro" \
  budget-app
```

Useful Docker commands:

```bash
docker logs -f budget-app       # view server logs
docker restart budget-app       # restart container
docker stop budget-app && docker rm budget-app   # stop and remove container
```

### Option C: Run Directly with Node.js (No Docker)

Requires **Node.js 20+** and **npm**.

```bash
# 1. Install workspace dependencies (server + client)
npm install

# 2. Build the production frontend bundle (outputs to client/dist)
npm run build

# 3. Start the server (default http://localhost:3000, DB in ./data/budget.db)
npm start
```

For local frontend/backend development with live reload, run two terminals:

```bash
# Terminal 1: API server on http://localhost:3000
npm start

# Terminal 2: Vite dev server (proxies /api to http://localhost:3000)
npm run dev --workspace=client
```

---

## Configuring Plaid API Keys (Bank Sync)

Plaid integration uses **your own** personal Plaid credentials. Never commit `.env` to git.

### 1. Get your API keys
1. Sign up or log in at [dashboard.plaid.com](https://dashboard.plaid.com).
2. Go to **Developers → Keys** and copy:
   - `client_id` → `PLAID_CLIENT_ID`
   - `sandbox` or `production` secret → `PLAID_SECRET`
3. Update `.env`:
   ```env
   PORT=3000
   DATA_DIR=./data

   PLAID_CLIENT_ID=your_client_id_here
   PLAID_SECRET=your_secret_here
   PLAID_ENV=sandbox   # change to "production" when connecting real banks
   ```

### 2. Local HTTPS Setup (Required for OAuth Banks in Production)

Many real financial institutions use OAuth redirects, which require **HTTPS** (`https://localhost:3000/`).

When both `certs/key.pem` and `certs/cert.pem` exist in the project root (or mounted to `/app/certs` in Docker), the server automatically starts in **HTTPS** mode.

**Recommended way with `mkcert`** (trusted by your browser with no "Not Secure" warning):

```bash
# macOS (Homebrew)
brew install mkcert
mkcert -install

# Generate trusted localhost certificate inside ./certs
mkdir -p certs
mkcert -key-file certs/key.pem -cert-file certs/cert.pem localhost 127.0.0.1 ::1
```

*(Alternative without `mkcert`: generate a self-signed cert with `openssl req -x509 -newkey rsa:2048 -keyout certs/key.pem -out certs/cert.pem -days 3650 -nodes -subj "/CN=localhost"`.)*

Then register the redirect URI in Plaid:
1. In Plaid Dashboard, go to **Developers → API → Allowed redirect URIs**.
2. Add `https://localhost:3000/` (match the `PORT` you use).
3. Uncomment and set in `.env`:
   ```env
   PLAID_REDIRECT_URI=https://localhost:3000/
   ```
4. Restart the server or Docker container, and open `https://localhost:3000`.

### 3. Linking & Managing Institutions (Quota Tips)
- **No auto-sync:** Syncing only happens when you click **Sync all institutions** or a single account's sync button.
- **Connect New Institution:** Only use **+ Connect New Institution** once per bank login (each new connection creates 1 Plaid Item).
- **2FA / Expired Login (`ITEM_LOGIN_REQUIRED`):** Do **not** delete and re-link the institution. Click **Re-auth 2FA (0 Quota)** to refresh credentials in-place via Plaid Update Mode (uses 0 additional quota).
- **Adding new accounts at an already-linked bank:** Click **+ Add Accounts (0 Quota)** to open Update Mode with account selection enabled.

---

## Migrating Existing Data to a New Machine

Everything lives in at most three local items (all gitignored):

| Item | Path | Contains |
| --- | --- | --- |
| **Database** | `./data/budget.db` | All accounts, transactions, budgets, categories, merchant rules, projects, refund links, and Plaid `access_token`s |
| **Environment** | `./.env` | `PORT`, `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `PLAID_REDIRECT_URI` |
| **TLS Certs** *(optional)* | `./certs/key.pem`, `./certs/cert.pem` | Local HTTPS certificates (or regenerate with `mkcert` on the new machine) |

### Steps to Migrate
1. **Stop** the app on your old machine first so SQLite flushes its WAL journal cleanly (`docker stop budget-app` or `Ctrl+C`).
2. Copy `./data/budget.db` (plus `budget.db-wal` and `budget.db-shm` if present) and `./.env` to the new machine's cloned repo directory.
3. On the new machine, generate local certs with `mkcert` (if using HTTPS) and start the app:
   ```bash
   docker compose up -d --build
   # or: npm install && npm run build && npm start
   ```
4. Your existing Plaid connections and history will work immediately — **no need to re-link banks** (0 extra Plaid quota).

---

## Environment Variables Reference

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the server listens on (HTTP by default, HTTPS if `certs/key.pem` & `certs/cert.pem` exist) |
| `DATA_DIR` | `./data` | Directory holding `budget.db` (created automatically) |
| `PLAID_CLIENT_ID` | — | Optional Plaid API Client ID |
| `PLAID_SECRET` | — | Optional Plaid API Secret (keep private) |
| `PLAID_ENV` | `sandbox` | `sandbox` \| `development` \| `production` |
| `PLAID_REDIRECT_URI` | — | Optional HTTPS OAuth redirect URI (e.g. `https://localhost:3000/`) |
| `DOWNLOADS_DIR` | `~/Downloads` | Optional folder scanned by **Sync from Downloads** for manual statement CSVs |

---

## Everyday How-To

### Try with Synthetic Sample Data
Want to explore the UI before connecting a bank? Generate and import a dummy dataset:

```bash
npm run make-fixture
npm run import -- /tmp/fixture-export
```

### Importing Bank Statements via CSV
For accounts that are manual / not supported by Plaid:
1. Open the account in the **Accounts** tab and choose **Import CSV**.
2. Either upload/paste a CSV statement (auto-detects date, merchant/description, amount, reference, and category columns) or click **Sync from Downloads** to scan `DOWNLOADS_DIR` / `~/Downloads` for matching statement CSVs.
3. Re-importing the same statement is **idempotent** — duplicates are automatically skipped.

### Importing a JSON/CSV Export Directory
To import a full backup directory (`accounts.json`, `transactions.json` or `transactions.csv`, `budgets.json`, `categories.json`, `merchant_rules.json`, `projects.json`, `refund_links.json`):

```bash
npm run import -- <export-dir>
```

### Backup
Back up `./data/budget.db` (ideally while the app is stopped, or using `sqlite3 data/budget.db ".backup 'budget-backup.db'"`).
