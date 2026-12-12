# Housr Pricing — Short Stays

Daily price, rating and room-availability intelligence for Housr's short-stay properties.

Every day it collects:
- **our prices** on Housr's own booking site (letsbook.me), MakeMyTrip and Goibibo;
- **nearby competitors' prices** on MakeMyTrip, for every property's comp set;
- **star ratings** from MakeMyTrip, Goibibo and Google;
- **our rooms** for each night (total, available, sold and ARR), read from the SS Pricing & Availability sheet.

The dashboard puts it side by side: are we cheaper or dearer than the hotels around each property, tonight and on any other night?

---

## Contents

1. [How it fits together](#how-it-fits-together)
2. [Repository layout](#repository-layout)
3. [Tech stack](#tech-stack)
4. [The Chrome extension](#the-chrome-extension)
   - [Scrapling collector (our booking pages)](#scrapling-collector-our-booking-pages)
5. [Google Apps Script and the sheets](#google-apps-script-and-the-sheets)
6. [The backend API](#the-backend-api)
7. [The dashboard](#the-dashboard)
8. [Daily workflow](#daily-workflow)
9. [Run locally](#run-locally)
10. [Tests and CI](#tests-and-ci)
11. [Deployment](#deployment)
12. [Configuration and secrets](#configuration-and-secrets)
13. [Troubleshooting](#troubleshooting)
14. [Further docs](#further-docs)

---

## How it fits together

```
                      ┌────────────────────────────── your laptop ───────────────────────────────┐
                      │                                                                           │
  letsbook.me ◄───────┤  Chrome extension "Housr Price Recorder" (Manifest V3)                    │
  makemytrip.com ◄────┤   • opens each hotel page in a normal Chrome tab, reads price + stars    │
  goibibo.com ◄───────┤   • Google Maps place page for each property's Google stars             │
  google.com/maps ◄───┤   • runs only when you press a button; paces itself to avoid blocks     │
                      │                         │ saves rows (HTTPS POST + token)                 │
                      └─────────────────────────┼─────────────────────────────────────────────────┘
                                                ▼
                        Google Apps Script web app (apps_script/Code.gs)
                          ├─ reads/writes the pricing spreadsheet (prices, comp sets, ratings)
                          └─ reads the separate SS Pricing & Availability sheet (rooms; read-only)
                                                ▲
                                                │ server-to-server (token never leaves the server)
  Browser ──/api──► Dashboard (Vercel, React) ──rewrite──► Backend (Vercel, Express)
             sign-in cookie                       sign-in, validation, 60 s cache, rate limits
```

- The **extension** is the only part that visits MakeMyTrip, Goibibo, letsbook.me and Google. It runs on your computer, in your Chrome.
- **Apps Script** is the data layer: one web app in front of Google Sheets.
- The **backend** is the only thing that talks to Apps Script for the dashboard, so the Apps Script token never reaches a browser.
- The **dashboard** is a static React app on Vercel. Its `/api/*` calls are forwarded to the backend on the same domain.

---

## Repository layout

| Path | What it is |
| --- | --- |
| [`extension/`](extension) | Chrome extension (Manifest V3): run buttons, page loading, parsing, pacing, retries, saving |
| [`collectors/scrapling/`](collectors/scrapling) | Python collector: our letsbook.me booking pages (price, taxes, total, sold out) with [Scrapling](https://github.com/D4Vinci/Scrapling), saved like the extension |
| [`apps_script/`](apps_script) | `Code.gs`: the Google Apps Script web app over the spreadsheets, plus its tests |
| [`backend/`](backend) | Express API: sign-in, validation, caching, rate limits, proxy to Apps Script |
| [`dashboard/`](dashboard) | React + TypeScript + Vite app |
| [`docs/`](docs) | [Deployment](docs/DEPLOYMENT.md), [testing](docs/TESTING.md) and [comp sets](docs/COMP_SETS.md) guides |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | CI: lint, type checks, builds and every test suite |
| [`vercel.json`](vercel.json) | Vercel config for the dashboard project (build + `/api` proxy) |

Inside each part:

```
extension/
  manifest.json      permissions and host permissions
  background.js      service worker: starts runs, drains the queue, opens tabs, saves, retries
  auto_core.js       pure run logic: page lists, dates, parsing glue, Google matching, pacing policy
  scheduler.js       lanes, gaps between pages, block pauses, what loads next
  parse.js           reads price, taxes, sold-out and ratings from page text
  popup.html/.js     manual capture popup;  popup_auto.js: run buttons and run status
  properties.js      fallback property list
  test/              unit tests, parser fixtures and a full service-worker simulator

apps_script/
  Code.gs            doGet (reads) and doPost (writes) actions
  test/              logic, chaos, comp sets, duplicate-save and room-availability tests

backend/
  server.js / app.js routes, middleware, auth, cache
  lib/               appsScript client, read cache, password hashing, tokens, validation
  scripts/           auth-setup, import-compsets, watch-extension
  test/              API, security, chaos, cache, comp sets, room availability, load tests

dashboard/src/
  pages/             Prices, Competitors, Reviews, Comp sets, Overview, Analytics, …
  components/        layout, tables, charts, comp sets, the rooms band, star ratings, …
  hooks/             data hooks (prices, comp sets, reviews, ratings, room availability, …)
  lib/               pure logic (analytics, room parsing, ratings, dates, CSV, …)
  services/          API client with shared requests and last-good-data cache
```

---

## Tech stack

| Layer | Technology |
| --- | --- |
| **Data capture** | Chrome extension, Manifest V3; plain JavaScript; `chrome.tabs`, `chrome.scripting`, `chrome.storage`, `chrome.alarms` |
| **Data store** | Google Sheets |
| **Data API** | Google Apps Script web app (V8 runtime), token-protected |
| **Backend** | Node.js ≥ 20, Express 4, `express-rate-limit`, `cookie-parser`, `cors`, `dotenv`; scrypt password hashing, signed session cookies |
| **Dashboard** | React 19, TypeScript 5, Vite 8, Tailwind CSS 3, Recharts, lucide-react icons, Plus Jakarta Sans |
| **Tests** | Node's built-in test runner (`node --test`), Vitest 5 + Testing Library + jsdom, Playwright-core for end-to-end |
| **Lint / types** | oxlint, `tsc` |
| **Hosting** | Vercel: two projects (dashboard and backend), auto-deploy from `main` |
| **CI** | GitHub Actions |

---

## The Chrome extension

**Housr Price Recorder.** Load it unpacked from `extension/`. It never runs by itself: you start each run from its popup.

### Run buttons

| Button | What it loads | Approx. time, sites rested | Within 3 h of a run |
| --- | --- | --- | --- |
| **▶ Everything** | Our prices, then every competitor | ~1 h | ~1 h 25 min |
| **▶ Our prices** | Our properties on letsbook.me and MakeMyTrip; Goibibo only on each property's weekly day | ~10 min | ~15 min |
| **▶ Competitors** | Every comp set (15 sets, 85 hotels), on MakeMyTrip only | ~55 min | ~1 h 10 min |
| **▶ Google stars** | The Google Maps place page of each property | ~10 min | same |
| **■ Stop run** | Ends the current run; nothing already saved is lost | | |

**Recommended routine:** one **▶ Everything** run a day, plus **▶ Google stars** whenever you like (it doesn't touch MakeMyTrip or Goibibo).

### What one run does

1. **Builds the page list, in this order.**
   - **Our letsbook.me pages**, then **our MakeMyTrip pages** (every active property in `Property_Master`).
   - **Then competitors:** every comp set, on MakeMyTrip only. Competitors without a valid MakeMyTrip link are never loaded.
   - **Our Goibibo pages last**, and only those due (see "Goibibo: read weekly, estimated daily" below).
   - **Once a day:** pages already saved for tonight (a price or sold out) are left out, so a second run the same day only loads what is missing. Google stars count when saved today.
2. **Chooses its pace.**
   - **Normal pace:** used if no MakeMyTrip/Goibibo page was loaded in the last 3 hours. Pages start 30–45 s apart for both sites together.
   - **Safe pace:** used otherwise. Pages start 40–60 s apart.
   - letsbook.me and Google have their own, shorter gaps.
3. **Loads one page at a time** in a background Chrome tab, for tonight → tomorrow (one night, IST).
   - It adds the dates to the link and checks the page really shows them.
   - It waits for the price block, then reads the price, taxes, sold-out state and star rating (`parse.js`).
4. **Saves each result** to Apps Script immediately.
   - A capture id prevents duplicate rows if a save is retried.
   - Failed saves wait in an outbox and are retried.
5. **Handles failures.** Failed pages are retried every 10 minutes (up to 6 times) for up to 4 hours after the run starts.

### Avoiding blocks

MakeMyTrip and Goibibo (one company, one bot protection) block traffic when too many pages come from one connection in a few hours. A block shows a blank "200-OK" page. The extension:
- loads fewer pages per run: since 12 Dec 2026, about 127 MakeMyTrip/Goibibo pages for Everything (competitors on MakeMyTrip only), down from 212;
- keeps a steady pace, with both sites sharing one queue;
- on a block, **pauses both sites for 30 min, then 45 min**, switches to the safe pace and slows down;
- **after the 3rd block in a run, stops loading MakeMyTrip/Goibibo** for that run. Our own pages are already done, because they're loaded first;
- treats 3 "listing removed" pages in a row as a block, not as dead links.

**Lesson from 11–12 Dec 2026:** several runs a day, plus manual searching from the same connection, led to blocks even after a night's rest. Run once a day.

### Goibibo: read weekly, estimated daily

MakeMyTrip and Goibibo are one company. In our readings (3–12 Dec 2026) they sold out together on 98–100% of nights, and Goibibo's price was 0.89–1.23× MakeMyTrip's on 80% of 179 paired nights (our properties and competitors, read minutes apart). So:
- **Our Goibibo pages are read once a week per property**, each on its own fixed day (about 2 a day). A property is also read if it has no Goibibo reading in the last 7 nights, or has no MakeMyTrip page to estimate from.
- **If Goibibo blocks during a run**, its remaining pages are dropped for that run (pages of properties without a MakeMyTrip page still wait and retry).
- **The dashboard** fills a Goibibo box with no reading for the night from that night's MakeMyTrip box:
  - "Sold out · per MakeMyTrip 12:07 pm ↗" when MakeMyTrip is sold out;
  - "≈ ₹1,780–2,450 · est. from MMT ₹2,000" otherwise: MakeMyTrip × the hotel's usual Goibibo/MakeMyTrip gap (10th–90th percentile of its paired nights in the last 30 days; with fewer than 4 pairs, the gap across all hotels). Code: `dashboard/src/lib/siteEstimate.ts`.
- **How good the range is:** tested on all 182 real paired nights, each predicted from the other nights only, the real Goibibo price fell inside the range on **76%** of nights; the range is about 32% of the MakeMyTrip price wide. Misses are hotel-specific (some hotels are steadily 1.25–1.5× or 0.65–0.8× on Goibibo), so a range is a guide, never a price: it is never "cheapest" and never used in any analysis. More weekly readings make each hotel's own gap more accurate.
- Every sold-out on the dashboard says **where and when it was seen**, with a link to that hotel's page for that night, so it can be checked by hand.

### Competitors

- Every run reads **every comp set** (15 sets, 85 hotels), on MakeMyTrip only. Their Goibibo box shows the range estimate above.
- If a block stops a run early, the hotels not reached show their **last price, in grey, with its date** on the dashboard. They never get the "Cheapest" tag.
- Optional rotation: setting `A.COMP_GROUPS` in `auto_core.js` to 2 or more splits the comp sets into groups of about equal pages, one group per run. Runs are shorter, but each competitor is refreshed less often.

### Google stars

- The extension opens each property's Google Maps place page and reads the star rating and review count (no Google API).
- A place is saved only if its name or website says Housr and its name/address matches the property.
- Five properties whose Google name differs are **pinned to their Google place id** in `auto_core.js` (`A.GOOGLE_PLACES`).
- A Google "unusual traffic" page stops Google for that run immediately.

### The popup shows

- last run: saved, failed, pending retries;
- whether the next run will use the normal or safe pace;
- the last problem;
- the list of failed pages.

### Scrapling collector (our booking pages)

[`collectors/scrapling/`](collectors/scrapling) reads each active property's **letsbook.me booking
page** for a night and saves **room price, taxes, total with taxes or sold out** to the sheet,
exactly as the extension saves a Housr-site reading (site `housr`, Raw + Summary), stamped with the
time it was read. The dashboard shows it in the "Our site" column, and the extension then skips that
page for the night. It uses the extension's own page rules: `tests/` runs the extension's
JavaScript and the Python on the same real page samples and requires the same answer.

- Only our letsbook.me pages. MakeMyTrip and Goibibo stay with the extension.
- One browser for the run, 4–6 s between pages (about 3.5 min for 15 properties). If letsbook.me
  blocks, the run stops.
- Secrets from the environment or the backend `.env` (`--env-file`); never printed.

```powershell
cd collectors\scrapling
py -3.12 -m venv .venv; .venv\Scripts\python -m pip install -r requirements.txt; .venv\Scripts\scrapling install
.venv\Scripts\python run.py --env-file ..\..\backend\.env                      # tonight, saved
.venv\Scripts\python run.py --checkin 2026-12-20 --dry-run --env-file ..\..\backend\.env
```

Details: [collectors/scrapling/README.md](collectors/scrapling/README.md).

---

## Google Apps Script and the sheets

`apps_script/Code.gs` is deployed as a **web app**. Every call needs the token stored in the script property `TOKEN`.

### Main pricing spreadsheet (the script's own)

| Tab | Holds |
| --- | --- |
| `Property_Master` | Our properties: name, city, active flag, letsbook.me / MakeMyTrip / Goibibo links |
| `Raw` / `Summary` | Every price capture of our properties / latest per property and site |
| `Comp_Set` | Competitors: comp set, role, links, baseline rating, notes, active flag |
| `Rate_Rules` | Per property: its comp set, room type, floor, ceiling, target index, max change |
| `Comp_Raw` | Every competitor price capture (price, taxes, sold-out, rating) |
| `Reviews` | Latest rating per property and site (MakeMyTrip, Goibibo, Google) |
| `Rating_History` / `Review_Log` | Rating time series / every review seen |

### Read actions (`doGet ?action=…`)

`properties` · `pricing` · `trends` · `reviews` · `reviewLog` · `ratingHistory` · `compSets` · `compPricing` · `roomAvailability`

### Write actions (`doPost {action: …}`)

`saveCompPrice` · `saveReviews` · `addProperty` · `updateProperty` · `deleteProperty` · `removeProperty` · `addCompetitor` · `updateCompetitor` · `removeCompetitor` · `updateRateRule` · `importCompSets`

All text written to the sheet is guarded against formula injection.

### SS Pricing & Availability sheet (separate, read-only)

- `roomAvailability` opens it by the script property **`SS_BOOKINGS_SHEET_ID`**. The id is never in code.
- It returns three tables:

| Tab | What is sent |
| --- | --- |
| `Daily Availability SS Rooms` | Rooms still available per property per night |
| `Daily Booked` | **Rooms sold only.** The column under each date (Nights). Revenue columns never leave Google. |
| `Daily ARR` | Average room rate per sold room per night |

- City summary rows are dropped.
- The dashboard works out **Total = available + sold**.

**Deploying a change:** paste `Code.gs` into the editor, save, then **Deploy → Manage deployments → Edit → New version**. That keeps the web app URL the backend uses.

---

## The backend API

An Express app (`backend/app.js`), deployed as the Vercel project `backend`. Every `/api` route except sign-in needs a valid session cookie.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Status (public) |
| POST | `/api/auth/login` · `/api/auth/logout` | Sign in (ID + password) / out |
| GET | `/api/auth/me` | Current session |
| GET | `/api/properties` · `/api/pricing` · `/api/trends` | Our properties and prices |
| GET | `/api/reviews` · `/api/reviews/log` · `/api/ratings/history` | Ratings and reviews |
| GET | `/api/comp-sets` · `/api/comp-pricing` | Competitors, rate rules, competitor prices |
| GET | `/api/room-availability` | Available / sold / ARR tables from the bookings sheet |
| POST, PUT, DELETE | `/api/properties[/:id]` | Manage properties |
| POST, PUT, DELETE | `/api/comp-sets/competitors[/:id]`, PUT `/api/comp-sets/rules` | Manage comp sets |

**Security**
- scrypt-hashed password; HttpOnly signed session cookie with idle and absolute expiry.
- Writes need a CSRF header and an allowed origin.
- Rate limits on sign-in and writes.
- Input validation on every query and body.
- Upstream error details are never passed to the browser.

**Speed**
- Reads are cached for 60 s and can serve the last good answer if Apps Script is slow.
- Writes clear the cache.

---

## The dashboard

React + TypeScript + Vite, deployed as the Vercel project `dashboard`.

| Tab | Shows |
| --- | --- |
| **Prices** | Tonight's price for each property on our site, MakeMyTrip and Goibibo; cheapest marked; star ratings by each name |
| **Competitors** | Per property: the **rooms band** (Total · Available · Sold · ARR, "Sold out" at 0 available), then our price vs every competitor on MakeMyTrip and Goibibo; stars on every hotel |
| **Reviews** (beta) | Star ratings per property and site, with history and guest comments |
| **More →** | Overview, Pricing, Property management (links), Analytics, Pricing intelligence, Comp sets (analysis + management), Ratings, Collection logs, Settings |

Across the app:
- **Stay-date strip:** pick any night; every tab follows it.
- **Property search** (Ctrl/⌘ K): filter everything to one property.
- **"Last fetched" pill:** when the newest price was saved.
- **Light/dark theme.**
- **CSV exports.**
- **Instant load** from the last data kept in the browser, then a fresh fetch.
- The rooms band re-reads the bookings sheet every minute and when you return to the tab.

---

## Daily workflow

1. **Morning (once a day)**
   - In Chrome, open the extension and press **▶ Everything**.
   - Keep Chrome open and the laptop awake until it finishes (~1 h; our own prices are done in the first ~10 min).
   - Optionally press **▶ Google stars** before or after.
2. **During the run (optional):** watch it live from a terminal (see below), or in the popup.
3. **On the dashboard:** check Prices, Competitors (rooms band and competitor prices) and Reviews.
4. **Comp-set changes:** edit them in *More → Comp sets → Manage*, or import a full set with `backend/scripts/import-compsets.mjs` (see [docs/COMP_SETS.md](docs/COMP_SETS.md)).

**Watch a run live from a terminal:**

```bash
# each price as it lands in the sheet, with progress and warnings
node backend/scripts/watch-extension.mjs --every 15
```

---

## Run locally

Needs **Node.js 20.19 or newer**.

```bash
# 1. Backend
cd backend
npm install
cp .env.example .env      # fill in APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN
npm run auth:setup        # choose the sign-in ID and password
npm run dev               # http://localhost:3001

# 2. Dashboard (second terminal)
cd dashboard
npm install
npm run dev               # http://localhost:5177  (/api is proxied to the backend)
```

**Chrome extension**
1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `extension/`.
2. In the extension's **Settings**, enter the Apps Script web app URL and token.
3. After changing extension files, press **reload** on the extension. Never do this during a run.

**Apps Script**
1. Paste `apps_script/Code.gs` into the Apps Script project bound to the pricing spreadsheet.
2. Set the script properties `TOKEN` and, for the rooms band, `SS_BOOKINGS_SHEET_ID`.
3. Deploy as a web app, and deploy a new version after every change.

---

## Tests and CI

```bash
node --test extension/test/                       # parsers, run logic, pacing, rotation, full worker simulation
for f in apps_script/test/*.test.js; do node "$f"; done   # Apps Script actions on a fake SpreadsheetApp
npm test --prefix backend                         # API, security, chaos, cache, comp sets, room availability
npm test --prefix dashboard                       # unit + component tests
npm run lint --prefix dashboard && npm run typecheck --prefix dashboard
npm run test:e2e --prefix dashboard               # end-to-end in a locally installed Chrome / Edge
(cd collectors/scrapling && python -m unittest discover -s tests)   # Scrapling collector (needs node)
```

At the last full run (12 Dec 2026):

| Suite | Tests |
| --- | --- |
| Extension | 175 |
| Backend | 428 |
| Dashboard | 351 |
| Apps Script | 5 test files |

**CI** ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint, type checks, builds and the backend, dashboard, extension, Apps Script and Scrapling collector suites on every push and pull request. Details: [docs/TESTING.md](docs/TESTING.md).

---

## Deployment

| What | Where | How it updates |
| --- | --- | --- |
| Dashboard | Vercel project `dashboard` (repo root, `vercel.json`) | Automatically on every push to `main` |
| Backend | Vercel project `backend` (`backend/`, `backend/vercel.json`) | Automatically on every push to `main` |
| Apps Script | Google Apps Script | Manually: new version of the existing deployment |
| Extension | Your Chrome | Manually: replace the files, then **reload** in `chrome://extensions` |

**Merging to `main` deploys to production.** Full steps, environment variables and the live addresses: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Configuration and secrets

Secrets live only in environment variables and script properties, never in the repo:

| Where | Names |
| --- | --- |
| Backend (`backend/.env` locally, Vercel settings in production) | `APPS_SCRIPT_URL`, `APPS_SCRIPT_TOKEN`, `AUTH_USER_ID`, `AUTH_PASSWORD_HASH`, `AUTH_SESSION_SECRET`, `FRONTEND_ORIGINS`, `NODE_ENV`, `PORT` |
| Apps Script (script properties) | `TOKEN`, `SS_BOOKINGS_SHEET_ID` |
| Extension (its Settings) | Apps Script URL and token, kept in Chrome's local extension storage |

- [`backend/.env.example`](backend/.env.example) lists the backend variables. `backend/.env` is git-ignored; never commit it.
- The SS Pricing & Availability sheet should be shared **Restricted**, with the Apps Script's Google account as a viewer, not "anyone with the link".

---

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Popup: "blocked … 200-OK" | MakeMyTrip/Goibibo bot protection. The run pauses by itself (30 then 45 min). Don't start another run or browse those sites from the same connection meanwhile. Fewer runs a day prevents it. |
| A new run loads nothing for a while | It's waiting out the pause left by an earlier block. Check the popup for the time. |
| Dashboard: "Unable to load" | The backend is down or still starting. Locally, start it and press Retry. |
| Rooms band: "not in the bookings sheet" | That night isn't in the sheet's tabs yet, or the property's row is missing there. |
| Rooms band missing, note "could not be loaded" | Apps Script's `roomAvailability` failed: check `SS_BOOKINGS_SHEET_ID` and that the script's account can open the sheet. |
| Google stars "wrong place" | Google showed another place. Pin the property's Google place id in `A.GOOGLE_PLACES`. |
| Competitor shows a grey price with a date | Not read for this night (e.g. a block stopped the run). That's its last known price. |

---

## Further docs

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Vercel setup, environment variables, live addresses, changing the sign-in
- [docs/TESTING.md](docs/TESTING.md): what each suite covers, accuracy checks, known limits
- [docs/COMP_SETS.md](docs/COMP_SETS.md): how comp sets, roles and rate rules work, and how to import them
- [backend/README.md](backend/README.md): backend details
