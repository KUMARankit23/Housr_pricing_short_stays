# Camoufox collector

Collects the same readings as the Chrome extension's **Run now** (our letsbook.me, MakeMyTrip and
Goibibo prices, competitor prices on MakeMyTrip, Google stars) using **Camoufox**, and saves them to
the same sheet through the Apps Script web app.

It reuses the extension's own code unchanged: `extension/parse.js` (page rules),
`extension/auto_core.js` (run logic, block detection, payloads, outbox) and `extension/scheduler.js`
(pace, pauses after blocks). Only the browser part is new: Camoufox runs as a Playwright server
started from Python, and Node drives it.

## Setup (once, Windows)

Needs Node.js 20+ and Python 3.10+.

```powershell
cd collectors\camoufox
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
# or, if camoufox lives in a venv:
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 -Python "C:\path\to\venv\Scripts\python.exe"
```

The setup script installs camoufox if needed, downloads its browser, installs the Node part with the
Playwright version that matches Camoufox, and asks for the Apps Script URL and token if there is no
`.env` (here or in `backend\`).

## Test first: dry run

A dry run opens the real pages in Camoufox, prints every reading and writes a CSV to `output\`, but
saves **nothing** to the sheet:

```powershell
npm run collect -- --dry-run --scope own --limit 5 --verbose
```

## Run

```powershell
npm run collect                       # everything: our prices, competitors, Google stars
npm run collect -- --scope own        # our properties only
npm run collect -- --scope comps      # competitors only
npm run collect -- --scope google     # Google stars only
npm run collect -- --help             # all options
```

`Ctrl+C` stops: the page in flight finishes and rows already captured are still saved.

Optional: `npm run login` opens Camoufox so you can sign in to MakeMyTrip/Goibibo once; the cookies
are kept in `state\cookies.json` (this computer only) and used by later runs.

## Watch a run from a phone (same Wi-Fi)

```powershell
npm run live
```

Prints an address such as `http://192.168.1.20:8090`. Open it on any phone or computer on the same Wi-Fi to
see each price as it is read. It follows whichever run is going, however it was started. The page is view
only: it cannot start, stop or change a run. Devices outside the Wi-Fi's own address range are refused;
there is no password, so anyone on that Wi-Fi with the address can look.

## Same rules as the extension

- Pages already saved for the night are not loaded again (`--no-skip` to load them anyway).
- MakeMyTrip + Goibibo share one pace (30–60 s between pages); a block pauses both for 30, then 45
  minutes, and the third block stops them for the run. Captchas are never solved or bypassed.
- Our Goibibo pages are read once a week per property; competitors on MakeMyTrip only.

## Tests

```powershell
npm test
```
