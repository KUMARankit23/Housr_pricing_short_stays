# Housr Pricing — Short Stays

Daily price and review intelligence for Housr short-stay properties. It compares the
Housr website (letsbook.me) with MakeMyTrip and Goibibo.

```
Chrome extension ──► Google Apps Script ──► Google Sheets
   (captures prices      (stores rows)            │
    and reviews)                                  ▼
Browser ──/api──► Dashboard (Vercel) ──rewrite──► Backend (Vercel) ──► Apps Script
```

| Folder | What it is |
| --- | --- |
| [`dashboard/`](dashboard) | React + TypeScript + Vite app. Shows tonight's prices, history, ratings and reviews, comp sets, property links and CSV exports. The header search (Ctrl/⌘ K) finds a property and filters every page to it until you choose *All properties*. |
| [`backend/`](backend) | Express API. Handles sign-in (ID + password) and proxies to Apps Script. The Apps Script token never reaches the browser. |
| [`extension/`](extension) | Chrome extension (Manifest V3). Captures prices and reviews when you press **▶ Run now** in its popup (no schedule). Failed pages are retried for up to 3 hours after you start. |
| [`apps_script/`](apps_script) | `Code.gs`, the Google Apps Script web app that reads and writes the spreadsheet. |
| [`docs/`](docs) | [Deployment](docs/DEPLOYMENT.md) and [testing](docs/TESTING.md) guides. |

## Run locally

Needs Node.js 20.19 or newer.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env      # fill in APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN
npm run auth:setup        # choose the login ID and password
npm run dev               # http://localhost:3001

# 2. Dashboard (second terminal)
cd dashboard
npm install
npm run dev               # http://localhost:5177, /api is proxied to the backend
```

### Chrome extension
1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `extension/`.
2. In the extension's Settings, enter the Apps Script web app URL and token.

### Apps Script
1. Paste `apps_script/Code.gs` into the Apps Script project bound to the spreadsheet.
2. Set the script property `TOKEN`.
3. Deploy as a web app. Redeploy after every change.

## Tests

```bash
npm test --prefix backend          # API, security, chaos and cache tests
npm test --prefix dashboard        # unit and component tests
npm run test:e2e --prefix dashboard   # end-to-end in locally installed Chrome / Edge
node --test extension/test/        # extension parsers, run logic and worker simulation
node apps_script/test/logic.test.js && node apps_script/test/chaos.test.js
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, type checks, builds and all
unit suites on every push and pull request. Results and coverage: [docs/TESTING.md](docs/TESTING.md).

## Configuration and secrets

Secrets live only in environment variables:
- locally, in `backend/.env`, which git ignores;
- in production, in Vercel project settings.

[`backend/.env.example`](backend/.env.example) lists every variable. Never commit a real `.env`.
