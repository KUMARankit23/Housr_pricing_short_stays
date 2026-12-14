// End to end in a REAL browser: the collector's browser session (src/browser.js) reads local
// copies of letsbook.me, MakeMyTrip, Goibibo and Google Maps whose prices are drawn late by
// JavaScript, and saves to a local fake Apps Script. Camoufox (Firefox) is not needed: the same
// session code is pointed at Chrome through a Playwright server. Skipped when no Chrome is found
// (set CHROME_PATH to run it).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const https = require("node:https");
const { spawnSync, spawn } = require("node:child_process");

const CHROME = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));
const OPENSSL = spawnSync("openssl", ["version"]).status === 0;
const skip = !CHROME ? "no Chrome found (set CHROME_PATH)" : !OPENSSL ? "openssl not found" : false;

const PAD = "<p>" + "x".repeat(300) + "</p>";
const late = (html, ms = 1200) => `<script>setTimeout(() => { document.getElementById("rooms").innerHTML = ${JSON.stringify(html)}; }, ${ms});</script>`;

function page(host, url) {
  if (/letsbook\.me$/.test(host)) {
    return `<title>Housr Wakad - Book</title><div id="rooms">Loading rooms…</div>${PAD}` +
      late("<div>Standard</div><div>₹1,100.00</div><div>Total for 1 Room • 1 Night</div><div>+ ₹55.00 Taxes &amp; fees</div><div>Total for stay</div><div>₹1,155.00</div><div>incl. taxes &amp; fees</div><button>Select Room</button>");
  }
  if (/makemytrip\.com$/.test(host)) {
    const name = url.includes("hotelId=77") ? "Treebo Rivera" : "Housr Wakad";
    return `<title>${name} | MakeMyTrip</title><h1>${name}</h1><div id="rooms"></div>${PAD}` +
      late("<div>Deluxe Room</div><div>₹ 3,200 Per Night:</div><div>₹ 1,588</div><div>+ ₹ 192 taxes &amp; fees</div><button>BOOK THIS NOW</button><div>3.5</div><div>Very Good(765 ratings)</div>");
  }
  if (/goibibo\.com$/.test(host)) {
    return `<title>Housr Wakad | Goibibo</title><h1>Housr Wakad</h1><div id="rooms"></div>${PAD}` +
      late("<div>This Property is Sold Out on Goibibo</div><div>No Rooms Available</div>");
  }
  if (/google\.com$/.test(host)) {
    return `<title>Google Maps</title><div id="rooms"></div>${PAD}` +
      late('<div role="main" aria-label="Housr Wakad"><span role="img" aria-label="4.1 stars"></span><span role="img" aria-label="120 reviews"></span><button aria-label="Address: Wakad, Pune"></button></div>');
  }
  return "<title>?</title>";
}

function cert(dir) {
  const key = path.join(dir, "key.pem"), crt = path.join(dir, "cert.pem");
  const r = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
  assert.equal(r.status, 0, "openssl");
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
}

const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

function fakeAppsScript(posts) {
  const PROPS = [{ property_name: "Housr Wakad", city: "Pune", is_active: true,
    housr_url: "https://letsbook.me/booking/housrwakad/billing/",
    makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=1",
    goibibo_url: "https://www.goibibo.com/hotels/housr-wakad-hotel-in-pune-1/" }];
  const COMPS = { competitors: [{ comp_id: "C1", comp_set_id: "S1", competitor: "Treebo Rivera", city: "Pune", is_active: true,
    makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=77" }], rules: [{ housr_property: "Housr Wakad", comp_set_id: "S1" }] };
  return http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      let out;
      if (req.method === "POST") { posts.push(JSON.parse(body)); out = { ok: true, action: "inserted" }; }
      else {
        const a = u.searchParams.get("action");
        out = a === "properties" ? { ok: true, data: PROPS } : a === "compSets" ? { ok: true, data: COMPS } : { ok: true, data: [] };
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
}

test("real browser: late-drawn prices, sold out, Google stars, saved to the sheet", { skip, timeout: 180000 }, async (t) => {
  const { A, Sched, Parse } = require("../src/core.js");
  const { prepareRun, drain, summary } = require("../src/run.js");
  const { openSession } = require("../src/browser.js");
  const pw = require("playwright-core");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "camoufox-e2e-"));
  const sites = https.createServer(cert(dir), (req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><meta charset=utf-8>" + page(String(req.headers.host || "").split(":")[0], req.url));
  });
  const sitePort = await listen(sites);
  const posts = [];
  const sheet = fakeAppsScript(posts);
  const sheetPort = await listen(sheet);
  const server = await pw.chromium.launchServer({
    executablePath: CHROME, headless: true,
    args: [`--host-resolver-rules=MAP * 127.0.0.1:${sitePort}, EXCLUDE 127.0.0.1`, "--ignore-certificate-errors", "--no-sandbox"]
  });
  t.after(async () => { await server.close().catch(() => {}); sites.close(); sheet.close(); });

  const session = await openSession({ A, Parse, wsEndpoint: server.wsEndpoint(), engine: "chromium", storageFile: path.join(dir, "cookies.json") });
  // Real browser, fake clock: the site rests between pages pass instantly.
  let now = Date.now();
  const events = [];
  const deps = {
    A, Sched, Parse, fetch: globalThis.fetch, url: `http://127.0.0.1:${sheetPort}/exec`, token: "T",
    openAndExtract: async (u, site) => { const f = await session.openAndExtract(u, site); now += 8000; return f; },
    now: () => now, sleep: async (ms) => { now += Math.max(0, ms); }, log: (e) => events.push(e), dryRun: false, shouldStop: () => false
  };
  const prep = await prepareRun(deps, { scope: "everything" });
  assert.equal(prep.ok, true, prep.error);
  const s = await drain(deps, prep.state);
  await session.close();

  const done = events.filter((e) => e.type === "page_done").map((e) => `${e.item.key}:${e.result.ok ? e.result.action : e.result.reason}`);
  const sum = summary(A, s);
  assert.equal(sum.failed, 0, JSON.stringify(done));
  const own = (site) => posts.find((p) => !p.action && p.site === site);
  assert.equal(own("housr").final, 1155);
  assert.equal(own("makemytrip").final, 1780);
  assert.equal(own("goibibo").sold_out, "YES");
  assert.equal(posts.find((p) => p.action === "saveCompPrice").final, 1780);
  assert.equal(posts.find((p) => p.action === "saveReviews" && p.site === "google").rating, 4.1);
  assert.ok(fs.existsSync(path.join(dir, "cookies.json")), "cookies kept for the next run");
});

test("CLI: dry run through the real browser saves nothing and writes a CSV", { skip, timeout: 120000 }, async (t) => {
  const pw = require("playwright-core");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "camoufox-cli-"));
  const sites = https.createServer(cert(dir), (req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<!doctype html><meta charset=utf-8>" + page(String(req.headers.host || "").split(":")[0], req.url));
  });
  const sitePort = await listen(sites);
  const posts = [];
  const sheet = fakeAppsScript(posts);
  const sheetPort = await listen(sheet);
  const server = await pw.chromium.launchServer({ executablePath: CHROME, headless: true,
    args: [`--host-resolver-rules=MAP * 127.0.0.1:${sitePort}, EXCLUDE 127.0.0.1`, "--ignore-certificate-errors", "--no-sandbox"] });
  t.after(async () => { await server.close().catch(() => {}); sites.close(); sheet.close(); });
  const envFile = path.join(dir, ".env");
  fs.writeFileSync(envFile, `APPS_SCRIPT_URL=http://127.0.0.1:${sheetPort}/exec\nAPPS_SCRIPT_TOKEN=T\n`);
  const bin = path.join(__dirname, "..", "bin", "collect.js");
  const child = spawn(process.execPath, [bin, "--dry-run", "--scope", "own", "--sites", "housr", "--ws", server.wsEndpoint(), "--engine", "chromium", "--env-file", envFile, "--no-cookies"], { encoding: "utf8" });
  let out = "";
  child.stdout.on("data", (c) => { out += c; });
  child.stderr.on("data", (c) => { out += c; });
  const code = await new Promise((r) => child.on("exit", r));
  assert.equal(code, 0, out);
  assert.match(out, /✔ housr\s+Housr Wakad\s+₹1,100 \+ ₹55 = ₹1,155/);
  assert.match(out, /Done: 1 priced, 0 sold out, 0 not read/);
  assert.match(out, /CSV: .*run_\d{4}-\d{2}-\d{2}_/);
  assert.equal(posts.length, 0, "dry run posts nothing");
  const csv = /CSV: (.*\.csv)/.exec(out)[1];
  assert.match(fs.readFileSync(csv, "utf8"), /Housr Wakad,ok,saved,1100,1100,55,1155/);
  fs.unlinkSync(csv);
});
