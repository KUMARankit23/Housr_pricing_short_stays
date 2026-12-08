# Deployment

Two Vercel projects deploy from this repository's `main` branch.

| Vercel project | Root Directory | Serves |
| --- | --- | --- |
| `housr-pricing-dashboard` | `dashboard` | The React app (Vite). `vercel.json` rewrites `/api/*` to the backend. |
| `housr-pricing-backend` | `backend` | The Express API (`server.js`). |

The browser only talks to the dashboard domain. `/api/*` is proxied to the backend's
production domain, which is set in `dashboard/vercel.json`. Because of that proxy, the
session cookie is first-party. If the backend's production domain changes, update that line.

## One-time setup

### 1. Backend project: environment variables (Production)

| Name | Value |
| --- | --- |
| `APPS_SCRIPT_URL` | Apps Script web app URL (ends in `/exec`) |
| `APPS_SCRIPT_TOKEN` | the script property `TOKEN` set in Apps Script |
| `AUTH_PHONE` | from `backend/.env` after `npm run auth:setup` |
| `AUTH_PASSWORD_HASH` | from `backend/.env` |
| `AUTH_SESSION_SECRET` | from `backend/.env` |
| `AUTH_TOTP_SECRET` | from `backend/.env` |
| `NODE_ENV` | `production` |

If a variable is missing or malformed, the API answers `503`. The function logs name the variable.

### 2. Dashboard project

- Root Directory: `dashboard`; Framework preset: Vite.
- The dashboard needs no environment variables.

### 3. Both projects

- Settings → Git: connect this repository; Production Branch: `main`.

### 4. Check

1. Open `https://<dashboard-domain>/api/health`. It should show `{"ok":true,...}`.
2. Sign in with your phone, password and authenticator code.

## Day-to-day

- Push to `main`, and Vercel builds both projects. Pull requests get preview deployments.
- CI (`.github/workflows/ci.yml`) runs lint, type checks, builds and all unit test suites.
- To sign everyone out: change `AUTH_SESSION_SECRET` in Vercel and redeploy.
- To change the password or phone: run `npm run auth:setup` again and update the four
  `AUTH_*` variables in Vercel.
- `apps_script/Code.gs` is not deployed by Vercel. After changing it, paste it into Apps
  Script and deploy a new version of the web app.
- The Chrome extension is loaded unpacked from `extension/`. After pulling changes, click
  Reload on `chrome://extensions`.
