# Deployment and daily running

Everything here runs on free tiers:

| Part | Where it runs | Cost |
| --- | --- | --- |
| Dashboard (website) | Vercel project `dashboard` | Free (Hobby plan) |
| Backend (API, sign-in) | Vercel project `backend` | Free (Hobby plan) |
| Data | Google Sheets + Apps Script web app | Free |
| Price capture | Camoufox collector (`collectors/camoufox`) on your own computer | Free |

```
Camoufox collector (your PC) ──► Apps Script ──► Google Sheet
Anyone with the link ──► Dashboard (Vercel) ──/api──► Backend (Vercel) ──► Apps Script
```

The dashboard is public on the internet. Anyone with the link sees the sign-in page. After
signing in with the shared **ID + password**, they see all the data. There is no authenticator
code.

> **Vercel Hobby is for personal, non-commercial use** (Vercel's terms). If your company needs
> this to stay strictly within those terms, upgrade the Vercel team to Pro, or check with Vercel.

## Live addresses

- Dashboard: https://dashboard-chi-sepia-16.vercel.app
- Health check: https://dashboard-chi-sepia-16.vercel.app/api/health should show `{"ok":true,...}`

To add a nicer name, open the `dashboard` project in Vercel → Settings → Domains → Add.

### Shown inside the Housr founder dashboard

The founder dashboard (housr-founder-dashboard.vercel.app) has a "Short-stay pricing" tab that shows this
dashboard in a frame. Two settings make that work and must stay:

- The root `vercel.json` (the file the `dashboard` Vercel project uses; `dashboard/vercel.json` is kept in step) sends
  `Content-Security-Policy: frame-ancestors …` naming the founder dashboard (plus `localhost` for local previews)
  instead of `X-Frame-Options: DENY`. Any other site still cannot frame it.
- Over https (NODE_ENV production, or a request Vercel forwarded with `x-forwarded-proto: https`) the session
  cookie is `SameSite=None; Secure; Partitioned` (`backend/app.js`, `cookieOptions`), so a sign-in made inside the
  frame works. The browser keeps that cookie separate from the one on the
  normal address.
- The founder dashboard holds the short-stays team ID and password and hands them to the frame
  (`dashboard/src/hooks/useEmbedSignIn.ts`: the app, on its sign-in screen inside a frame of an allowed page,
  posts "ready"; the parent answers with the credentials; the app signs in as the form would). Only the
  pages listed in `EMBEDDERS` there are spoken to — keep that list in step with `frame-ancestors`.

## How the two Vercel projects are set up

| Project | Root Directory | Config file | What it serves |
| --- | --- | --- | --- |
| `dashboard` | `.` (repo root) | `vercel.json` (root) | Builds `dashboard/`, serves `dashboard/dist`, and proxies `/api/*` to the backend |
| `backend` | `backend` | `backend/vercel.json` | The Express API (`server.js`) |

Both projects deploy automatically from the **`main` branch** of their connected GitHub repo.
The browser only talks to the dashboard domain. Requests to `/api/*` are forwarded to
`https://backend-kumarankit23s-projects.vercel.app`, which is set in `vercel.json` and
`dashboard/vercel.json`. If the backend's domain ever changes, update that line in both files.

## One-time: point Vercel at this repository

Both projects were first connected to the older repo `ANALYTICS_DASHBOARD_SHORT_STAYS`.
To deploy from **`Housr_pricing_short_stays`** instead, do this once for each project
(`dashboard`, then `backend`):

1. Open https://vercel.com, then open the project.
2. Settings → Git → **Disconnect** the old repository.
3. **Connect Git Repository** → GitHub → `KUMARankit23/Housr_pricing_short_stays`.
4. Check that Production Branch is `main`.
5. Settings → Build and Deployment → Root Directory:
   - `dashboard` project: leave it empty (`.`).
   - `backend` project: `backend`.

   Leave the build settings on their defaults. The `vercel.json` files set them.

Then merge the pull request into `main` (GitHub → Pull requests → Merge). Both projects build
in about a minute. Open the health check link above to confirm.

## Backend environment variables

Set these in the `backend` project → Settings → Environment Variables (Production):

| Name | Value |
| --- | --- |
| `APPS_SCRIPT_URL` | Apps Script web app URL (ends in `/exec`) |
| `APPS_SCRIPT_TOKEN` | The `TOKEN` script property in Apps Script |
| `AUTH_USER_ID` | The login ID, from `backend/.env` after running `npm run auth:setup` |
| `AUTH_PASSWORD_HASH` | From `backend/.env`. This is a hash, never the plain password |
| `AUTH_SESSION_SECRET` | From `backend/.env` |
| `NODE_ENV` | `production` |

- Older setups have `AUTH_PHONE` instead of `AUTH_USER_ID`. That still works: the phone number
  is the login ID.
- `AUTH_TOTP_SECRET` is no longer used and can be deleted.
- After changing any variable, redeploy: Deployments → latest → ⋯ → **Redeploy**.
- If a variable is missing or wrong:
  - the site shows "The server is not set up yet";
  - `/api/health` returns `503`;
  - the backend's function logs name the variable.

## Change the ID or password

```bash
cd backend
npm run auth:setup
```

The script asks for the ID (a username, email or phone number) and the password. It writes
`AUTH_USER_ID`, `AUTH_PASSWORD_HASH` and `AUTH_SESSION_SECRET` into `backend/.env`.

Then:

1. Copy those three values into Vercel (table above).
2. Delete `AUTH_PHONE` if it is there.
3. Redeploy.

Everyone is signed out and must use the new ID and password.

## Every day: running the price capture

The Camoufox collector runs on your computer and writes to the Google Sheet. The live dashboard
reads the sheet, so new prices show up for everyone automatically. It replaces the Chrome
extension: remove the extension from Chrome (`chrome://extensions` → Remove) so the two never load
MakeMyTrip/Goibibo at the same time.

1. Whenever you want fresh prices, in `collectors\camoufox` run `npm run collect`
   (our prices, every competitor, then Google stars; `--scope own|comps|google` for one part).
   - The collector never runs by itself: there is no schedule.
   - Keep the computer awake until the run finishes. Failed pages are retried, and retries can
     continue for up to 3 hours after the run starts.
   - To end a run early, press **Ctrl+C**: the page in flight finishes and captured rows are saved.
2. Afterwards, check the dashboard's **Collection Logs** page, or the CSV in `collectors\camoufox\output\`.

First-time setup on a computer (needs Node.js 20+ and Python 3.10+):

```powershell
cd collectors\camoufox
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
npm run collect -- --dry-run --scope own --limit 5 --verbose   # reads pages, saves nothing
```

The setup asks for the Apps Script web app URL and token if there is no `.env` in
`collectors\camoufox\` or `backend\`. After pulling new code (`git pull`), run the setup again if
`collectors/camoufox/package.json` changed.

## Apps Script

Vercel does not deploy `apps_script/Code.gs`. After changing it:

1. Paste it into the Apps Script project bound to the spreadsheet.
2. Deploy → Manage deployments → Edit → New version → Deploy.

The web app URL stays the same.

## When something goes wrong

| You see | What it means | Fix |
| --- | --- | --- |
| "ID or password is incorrect." | Wrong ID or password | The ID ignores case and spaces. The password does not |
| "Too many attempts. Please wait 15 minutes…" | 10 failed sign-ins in 15 minutes from one network | Wait 15 minutes |
| "The server is not set up yet…" | A backend variable is missing or invalid | Check the variables table, then redeploy |
| "Can't reach the server…" | You are offline, or Vercel is down | Check your internet and try again |
| "The server had a problem…", or pages say they could not load data | Apps Script is down, or its URL or token changed | Open the Apps Script URL. Check that `APPS_SCRIPT_URL` and `APPS_SCRIPT_TOKEN` match Apps Script |
| "The pricing data source took too long to respond." | Apps Script did not answer in 12 seconds, twice in a row, and the server had nothing saved yet to show instead | Reload in a minute. Once a list has loaded, the server keeps it for 30 minutes and shows it while Apps Script is slow or down; the response header `X-Data-Cache` says `stale` or `stale-error` when that happens |
| No new prices today | Nobody pressed Run now, or Chrome was closed / the computer slept during the run | Press **Run now** and keep Chrome open until it finishes |
| Signed out unexpectedly | The session ended (8 hours idle or 7 days total), or the secret changed | Sign in again |

### Why pages load fast

- The backend keeps each list (properties, prices, reviews, comp sets) in memory for 60 seconds. After that it
  asks Apps Script again but waits at most 2.5 seconds; if Apps Script is slower, or fails, it serves the last good
  copy (up to 30 minutes old) and stores the new answer for the next request. After any change you make in the
  dashboard, the next read always waits for fresh data.
- A read that times out (12 s) or fails in transit is retried once. Writes are never retried.
- In the browser, the search box, the page and its cards share one request per list for 15 seconds.
- The browser also keeps the last data it loaded (localStorage), so after the first visit every page opens
  instantly with that copy and swaps in fresh data when it arrives. It is deleted on sign-out or when the
  session ends, and ignored once it is more than 24 hours old.
- Each Vercel instance has its own memory, so the very first load after a quiet spell waits for Apps Script
  (usually 2–4 seconds).

## Day-to-day changes

- Work on a branch, open a pull request, and merge to `main`.
  - Vercel deploys `main`.
  - Pull requests get preview links.
- CI (`.github/workflows/ci.yml`) runs lint, type checks, builds and all test suites on every
  push and pull request.
- To sign everyone out: change `AUTH_SESSION_SECRET` in Vercel and redeploy.
