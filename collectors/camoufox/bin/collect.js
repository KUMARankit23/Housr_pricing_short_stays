#!/usr/bin/env node
// Collect prices, competitor prices and Google stars with Camoufox, and save them to the sheet.
// The same pages, rules, pace and sheet rows as the Chrome extension's Run now. Run with --help.
"use strict";
const path = require("node:path");
const { A, Sched, Parse } = require("../src/core.js");
const { prepareRun, drain, summary } = require("../src/run.js");
const { openSession } = require("../src/browser.js");
const { loadSettings, readJson, writeJson, acquireLock, liveLog } = require("../src/local.js");
const { createReporter, writeCsv, clock } = require("../src/report.js");

const ROOT = path.join(__dirname, "..");
const STATE_DIR = path.join(ROOT, "state");
const STATE_FILE = path.join(STATE_DIR, "collector-state.json");
const LOCK_FILE = path.join(STATE_DIR, "run.lock");
const LIVE_FILE = path.join(STATE_DIR, "live.log");         // this run's lines, for npm run live
const STORAGE_FILE = path.join(STATE_DIR, "cookies.json");
const OUTPUT_DIR = path.join(ROOT, "output");
const CONFIG_FILE = path.join(STATE_DIR, "config.json");   // written by scripts/setup.ps1 ({ python })
// Secrets: collectors/camoufox/.env if you made one with setup, else the backend's .env.
const DEFAULT_ENV = [path.join(ROOT, ".env"), path.join(ROOT, "..", "..", "backend", ".env")].find((f) => require("node:fs").existsSync(f)) || path.join(ROOT, ".env");

const HELP = `Housr price collector (Camoufox)

  npm run collect                          everything: our prices, competitors, Google stars
  npm run collect -- --scope own           our properties only (letsbook.me, MakeMyTrip, Goibibo)
  npm run collect -- --scope comps         competitors only (MakeMyTrip)
  npm run collect -- --scope google        Google stars only
  npm run collect -- --scope all           our prices + competitors (the extension's "Everything")

Options
  --dry-run              read pages and print the rows; nothing is saved to the sheet
  --limit N              load only the first N pages (testing)
  --sites a,b            only these sites: housr, makemytrip, goibibo, google
  --properties "a,b"     only properties whose name contains one of these (case and spaces ignored)
  --checkin YYYY-MM-DD   another night (today up to 180 days ahead; default tonight, IST)
  --no-skip              also load pages already saved for the night
  --headless             no browser window (sites block headless browsers more often)
  --python "<cmd>"       Python that has camoufox (default: CAMOUFOX_PYTHON, else python)
  --env-file <path>      APPS_SCRIPT_URL / APPS_SCRIPT_TOKEN (default: .env here, else ../../backend/.env)
  --no-cookies           start with a fresh profile and keep no cookies
  --ws <endpoint>        use an already running Playwright server instead of starting Camoufox
  --verbose              print every page as it starts and every dry-run row
  Ctrl+C                 stop: the page in flight finishes and captured rows are still saved`;

function parseArgs(argv) {
  const o = { scope: "everything", dryRun: false, limit: 0, sites: null, checkin: null, noSkip: false, headless: false,
    python: process.env.CAMOUFOX_PYTHON || readJson(CONFIG_FILE, {}).python || "", envFile: DEFAULT_ENV,
    cookies: true, ws: "", engine: "firefox", verbose: false, help: false };
  const val = (i) => { if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "--scope": o.scope = val(i); i++; break;
      case "--dry-run": o.dryRun = true; break;
      case "--limit": o.limit = parseInt(val(i), 10); i++; break;
      case "--sites": o.sites = val(i).split(",").map((s) => s.trim()).filter(Boolean); i++; break;
      case "--properties": o.properties = val(i).split(",").map((s) => s.trim()).filter(Boolean); i++; break;
      case "--checkin": o.checkin = val(i); i++; break;
      case "--no-skip": o.noSkip = true; break;
      case "--headless": o.headless = true; break;
      case "--python": o.python = val(i); i++; break;
      case "--env-file": o.envFile = path.resolve(val(i)); i++; break;
      case "--no-cookies": o.cookies = false; break;
      case "--ws": o.ws = val(i); i++; break;
      case "--engine": o.engine = val(i); i++; break;   // tests only (chromium against a local server)
      case "--verbose": case "-v": o.verbose = true; break;
      case "--help": case "-h": o.help = true; break;
      default: throw new Error(`unknown option ${a} (see --help)`);
    }
  }
  const scopes = ["everything", ...A.RUN_SCOPES];
  if (!scopes.includes(o.scope)) throw new Error(`--scope must be one of ${scopes.join(", ")}`);
  const sites = [...A.SITES, A.GOOGLE_SITE];
  if (o.sites) for (const s of o.sites) if (!sites.includes(s)) throw new Error(`--sites: unknown site "${s}" (use ${sites.join(", ")})`);
  if (o.limit && !(o.limit > 0)) throw new Error("--limit must be a positive number");
  if (o.checkin) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.checkin) || Number.isNaN(Date.parse(o.checkin))) throw new Error("--checkin must be YYYY-MM-DD");
    const today = A.istStayDates(Date.now()).checkin;
    if (o.checkin < today || o.checkin > A.addDaysIso(today, 180)) throw new Error("--checkin must be from today up to 180 days ahead");
  }
  return o;
}

async function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (e) { console.error(e.message); return 2; }
  if (opts.help) { console.log(HELP); return 0; }

  const live = liveLog(LIVE_FILE);
  const reporter = createReporter({ verbose: opts.verbose, live: live.write });
  const log = reporter.log;
  const settings = loadSettings(opts.envFile);
  if (settings.rawUrl && !settings.url) {
    console.error(`APPS_SCRIPT_URL in ${opts.envFile} is not the web app URL. Use the full address from Apps Script -> Deploy -> Manage deployments (or the extension's Settings): https://script.google.com/macros/s/AKfycb.../exec. An id starting with \"1\" is the script id, not the deployment.`);
    return 2;
  }
  if (!settings.url || !settings.token) {
    console.error(`APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN are missing. Put them in ${opts.envFile} or set them in the environment.`);
    return 2;
  }

  const lock = acquireLock(LOCK_FILE);
  if (!lock.ok) { console.error(`Another run is already going (pid ${lock.held && lock.held.pid}, started ${lock.held && lock.held.startedAt}).`); return 3; }

  live.start();

  let stopAsked = false;
  const onSigint = () => {
    if (stopAsked) { console.error("Stopping now."); process.exit(130); }
    stopAsked = true;
    log({ type: "stopping" });
  };
  process.on("SIGINT", onSigint);

  const persisted = readJson(STATE_FILE, {});
  let session = null;
  let s = null;
  let code = 0;
  try {
    const deps = {
      A, Sched, Parse, fetch: globalThis.fetch, url: settings.url, token: settings.token,
      now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), log,
      dryRun: opts.dryRun, shouldStop: () => stopAsked, openAndExtract: null
    };
    log({ type: "info", message: `Preparing ${opts.scope} run${opts.dryRun ? " (dry run: nothing is saved)" : ""}…` });
    const prep = await prepareRun(deps, { scope: opts.scope, checkin: opts.checkin, noSkip: opts.noSkip, sites: opts.sites, properties: opts.properties, limit: opts.limit }, persisted);
    if (!prep.ok) { console.error(prep.error); live.write(`[${clock(Date.now())}] ✖ Run not started: ${prep.error}\n`); return 2; }
    s = prep.state;
    const sk = s.skippedSaved;
    const skippedTotal = sk.own + sk.comp + sk.google + sk.goibiboWeekly;
    log({ type: "info", message: `Night ${s.checkin}: ${s.queue.length} pages to load${skippedTotal ? `, ${skippedTotal} left out (already saved ${sk.own + sk.comp + sk.google}, Goibibo weekly ${sk.goibiboWeekly})` : ""}. Pace: ${s.runMode}.` });
    if (!s.queue.length) return 0;

    const policy = A.policyAt(Date.now(), s.runWindow, s.runMode);
    const minutes = Math.round(Sched.estimateMs(s.queue, policy, 12000) / 60000);
    log({ type: "info", message: `About ${minutes} min if nothing is blocked. Starting Camoufox…` });
    session = await openSession({
      A, Parse, python: opts.python, wsEndpoint: opts.ws, engine: opts.engine, headless: opts.headless,
      storageFile: opts.cookies ? STORAGE_FILE : null, log
    });
    deps.openAndExtract = session.openAndExtract;
    await drain(deps, s);

    const sum = summary(A, s);
    const reasons = Object.entries(sum.byReason).map(([k, v]) => `${k} ${v}`).join(", ");
    log({ type: "info", message: `Done: ${sum.priced} priced, ${sum.sold_out} sold out, ${sum.failed} not read${reasons ? ` (${reasons})` : ""}${sum.skipped ? `, ${sum.skipped} skipped` : ""}.` });
    const cmp = reporter.rows.filter((r) => r.same_as_sheet);
    if (cmp.length) {
      const diff = cmp.filter((r) => r.same_as_sheet === "NO");
      log({ type: "info", message: `Compared with the sheet: ${cmp.length - diff.length} same, ${diff.length} different${diff.length ? " (" + diff.map((r) => `${r.site} ${r.property}`).join("; ") + ")" : ""}.` });
    }
    if (sum.failed || s.stopped) code = 1;
  } catch (e) {
    console.error("Run failed: " + (e && e.stack ? e.stack : e));
    live.write(`[${clock(Date.now())}] ✖ Run failed: ${String((e && e.message) || e).split("\n")[0]}\n`);
    code = 2;
  } finally {
    if (session) await session.close().catch(() => {});
    if (s) {
      if (reporter.rows.length) log({ type: "info", message: "CSV: " + writeCsv(OUTPUT_DIR, s.checkin, s.lastRunStart, reporter.rows) });
      // Kept between runs: when MakeMyTrip/Goibibo last saw a page (rested => faster pace) and the comp group.
      writeJson(STATE_FILE, {
        ...persisted,
        lastOtaPageAt: s.lastOtaPageAt || persisted.lastOtaPageAt || null,
        compGroupNext: A.nextCompGroup(s.compGroup, s.items),
        lastRun: { scope: s.scope, checkin: s.checkin, startedAt: new Date(s.lastRunStart).toISOString(), endedAt: s.lastRunEnd ? new Date(s.lastRunEnd).toISOString() : null,
          dryRun: opts.dryRun, summary: summary(A, s), errors: s.errors }
      });
    }
    process.off("SIGINT", onSigint);
    lock.release();
  }
  return code;
}

if (require.main === module) main().then((c) => { process.exitCode = c; });

module.exports = { parseArgs, main };
