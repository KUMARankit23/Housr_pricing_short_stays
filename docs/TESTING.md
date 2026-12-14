# Testing

How the project is tested, and the results of the full test pass on 8 Dec 2026.

## Run the suites

| Part | Command | Result (8 Dec 2026) |
| --- | --- | --- |
| Backend API | `npm test --prefix backend` | 440 / 440 pass |
| Backend load | `npm run test:load --prefix backend` | manual, about 5 min |
| Dashboard unit and component | `npm test --prefix dashboard` | 230 + 9 pass, 96.9 % line coverage |
| Dashboard end to end | `npm run test:e2e --prefix dashboard` | 12 / 12 journeys (Chrome and Edge) |
| Extension run logic and page rules (shared with the collector) | `node --test extension/test/` | 80 / 80 pass |
| Camoufox collector | `cd collectors/camoufox && npm ci && npm test` | 21 / 21 pass on 14 Dec 2026 (2 need a Chrome or Edge: set `CHROME_PATH`; CI has Chrome) |
| Apps Script | `node apps_script/test/logic.test.js` and `node apps_script/test/chaos.test.js` | all checks pass |

No suite needs network access or real secrets: the Apps Script and the OTA pages are stubbed.

## What is covered

### Backend
- **Sign-in:** ID + password (ID ignores case and spaces), same message for wrong ID or password, lockout, password hashing, the old verify route is gone.
- **Sessions:** signed session cookies, idle and absolute expiry.
- **Access control:** every protected route returns 401 without a session; CSRF header and Origin checks; CORS.
- **Abuse:** rate limits; injection, prototype-pollution, XSS and path-traversal attempts.
- **Bad input and Apps Script failures:**
  - Apps Script outages give 502.
  - Garbage replies are handled.
  - Impossible dates are rejected.
  - The 60-second read cache is tested.
- **Load:** a 1,000-connection test with autocannon, plus a memory soak.

### Dashboard
- **Libraries:** run under a non-India time zone on purpose, so any calculation that drifts away from IST fails.
  - CSV export, including the guard against spreadsheet formulas.
  - Period grouping (weeks start on Monday) and stay-date logic.
  - Price metrics and review analytics.
- **Every page and the shared layout** through Testing Library.
- **End to end:** builds the app and runs the real backend with a stubbed Apps Script and a controllable clock.
  - Sign-in, the tonight view, date ranges, filters, every CSV download, Ratings (all → city → property), and adding or editing properties.
  - Mobile and tablet layouts; going offline mid-session; session expiry; an accessibility smoke test.

### Camoufox collector
- The run loop with a fake clock: pacing, retries, block pauses, skipping pages already saved, dry runs, Ctrl+C.
- Starting the Camoufox server and reading its endpoint; the browser glue against a real browser through a Playwright server (Chrome in CI).
- Command-line options and settings.

### Extension (run logic and page rules, shared with the collector)
- Price parsers for Housr, MakeMyTrip and Goibibo. Sold-out and not-available pages are detected.
- Manual runs (nothing starts without Run now), retries inside the 3-hour run window, Stop run, and a fake-clock simulation of the background worker.
- Review extraction and stable review IDs.
- Regression tests for bugs found on live pages.

### Apps Script (`Code.gs`)
- Runs against a fake spreadsheet.
- Read actions, property add/edit/remove, review snapshots, rating history and review-log upserts.
- Duplicate reviews in one batch.
- Formula injection: text starting with `= + - @` is stored as plain text.
- Prototype-pollution keys are dropped.

## Live accuracy check (8 Dec 2026, stay 8 → 9 Dec)

A real Chrome window opened every property page. Two readings of each price were compared:
- the extension's parser;
- an independent reading of the page's own layout, at the same moment.

| Site | Pages | Exact match |
| --- | --- | --- |
| Housr (letsbook.me) | 13 | 13 / 13: room, taxes, total and dates |
| MakeMyTrip | 13 | 13 / 13: listed price, offer price, taxes, total and dates |
| Goibibo (review page after SELECT ROOM) | 13 | 13 / 13: base price, discount, taxes, total, coupon and dates |

Sold-out properties were recorded as sold out on both OTAs, never as a price from another date. Goibibo's coupon changes between visits (for example STEALDEAL or GOSMARTDEAL). This is expected, and the applied coupon is stored with each price.

The live check is not part of CI: it opens real third-party sites. It never signs in, books, or enters personal details.

## Bugs found by this test pass (all fixed)

- **Backend:**
  - Rate-limit key could be spoofed with headers.
  - Some client errors returned 500.
  - An Apps Script outage returned 500 instead of 502.
  - Impossible dates were accepted.
  - Missing security headers.
- **Apps Script:** duplicate reviews in one batch; spreadsheet formula injection.
- **Extension:**
  - Orphan tab after a worker restart.
  - Goibibo prices without a ₹ sign.
  - Goibibo links that ignored the stay date.
  - "Not available for selected dates" pages saving another date's price.
  - Goibibo sold-out wording.
- **Dashboard:**
  - Capture times shown in the browser's time zone instead of IST.
  - Price gaps shown 100× too large.
  - The "To date" filter dropped that whole day.
  - One malformed link blanked the Property Management page.
  - Ratings menu items could not be clicked, and opening a property scrolled to the wrong place.
  - Screen-reader roles on the date strip.
  - Undersized mobile buttons.
  - Saved dark theme flashed light on load.

## Known limits

- Safari is not tested (no WebKit on Windows).
- One serverless instance has about a 2.5-second cold read the first time a minute's data is fetched. The 1,000-connection load test cannot meet the latency target on a single Windows machine; Vercel scales instances out.
- Chart drawing is not unit tested, because charts do not render in jsdom. The end-to-end run covers the pages that contain them.
