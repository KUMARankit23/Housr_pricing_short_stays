// The browser part: start Camoufox (Python) as a Playwright server, connect to it from Node, and
// load + read one page the way the extension's background.js does with a Chrome tab.
"use strict";
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const LAUNCHER = path.join(__dirname, "..", "camoufox_server.py");
const IS_WIN = process.platform === "win32";

const ENDPOINT_RX = /ws:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|[A-Za-z0-9.-]+):\d{2,5}\/[A-Za-z0-9_-]+/;

/**
 * Camoufox launch options that keep the browser consistent with this computer and connection:
 * - os: the fingerprint's OS is this computer's (a macOS fingerprint on a Windows PC, with Windows
 *   fonts and font rendering, is an inconsistency sites can notice);
 * - geoip: timezone, locale and geolocation follow the public IP (needs camoufox[geoip], which
 *   scripts/setup.ps1 installs), so an Indian IP does not report a US timezone;
 * - locale: Indian English, like a guest booking from India.
 * CAMOUFOX_OPTIONS (JSON) still overrides any of these, e.g. {"geoip": false}.
 * (Camoufox's "humanize" cursor cannot run in server mode; the collector does not move the mouse.)
 */
function defaultServerOptions(platform = process.platform) {
  const os = platform === "win32" ? "windows" : platform === "darwin" ? "macos" : "linux";
  return { os, geoip: true, locale: "en-IN" };
}

/** "py -3.12" -> { cmd: "py", args: ["-3.12"] } */
function splitCommand(python) {
  const parts = String(python || (IS_WIN ? "python" : "python3")).trim().split(/\s+/);
  return { cmd: parts[0], args: parts.slice(1) };
}

/** Python's Playwright version (the Camoufox server speaks it), or null. */
function pythonPlaywrightVersion(python) {
  const { cmd, args } = splitCommand(python);
  const r = spawnSync(cmd, [...args, "-c", "import importlib.metadata as m; print(m.version('playwright'))"], { encoding: "utf8", shell: false });
  if (r.status !== 0) return null;
  return String(r.stdout || "").trim() || null;
}

/** Node's playwright-core version. */
function nodePlaywrightVersion() {
  try { return require("playwright-core/package.json").version; } catch (e) { return null; }
}

/** major.minor must match, or Playwright refuses the connection. */
const sameMinor = (a, b) => !!a && !!b && a.split(".").slice(0, 2).join(".") === b.split(".").slice(0, 2).join(".");

/** Kill a process and everything it started (Python -> Node driver -> Firefox). */
function killTree(child) {
  if (!child || child.exitCode != null || child.killed) return;
  try {
    if (IS_WIN) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGTERM");
  } catch (e) {
    try { child.kill("SIGKILL"); } catch (e2) { /* already gone */ }
  }
}

/**
 * Start `python camoufox_server.py <options>` and wait for its websocket endpoint.
 * Returns { wsEndpoint, stop() }.
 */
function startCamoufoxServer({ python, options = {}, timeoutMs = 120000, log = () => {} }) {
  const { cmd, args } = splitCommand(python);
  const child = spawn(cmd, [...args, LAUNCHER, JSON.stringify(options)], {
    stdio: ["ignore", "pipe", "pipe"], detached: !IS_WIN, windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", PYTHONWARNINGS: "ignore::FutureWarning" }
  });
  let tail = "";
  const keep = (chunk) => { tail = (tail + chunk).slice(-4000); };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { killTree(child); reject(new Error("Camoufox did not start within " + Math.round(timeoutMs / 1000) + " s.\n" + tail)); }, timeoutMs);
    const onData = (chunk) => {
      const text = String(chunk);
      keep(text);
      // The real endpoint is ws://host:port/<id>. Other lines may mention "ws://..." (help text),
      // and the endpoint line carries colour codes (live 14 Dec 2026: a run connected to 'ws://..."').
      const m = ENDPOINT_RX.exec(tail.replace(/\x1b\[[0-9;]*m/g, " "));
      if (m) {
        clearTimeout(timer);
        child.stdout.off("data", onData);
        // Keep draining the pipes so the server never blocks on a full buffer.
        child.stdout.on("data", (c) => log({ type: "server", text: String(c) }));
        resolve({ wsEndpoint: m[0], process: child, stop: () => killTree(child) });
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (c) => keep(String(c)));
    child.on("error", (e) => { clearTimeout(timer); reject(new Error(`Could not start Python ("${cmd}"): ${e.message}. Set --python or CAMOUFOX_PYTHON to the Python that has camoufox installed.`)); });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Camoufox server exited (code ${code}) before it was ready:\n${tail.trim()}`)); });
  });
}

/**
 * Open the browser session: Camoufox server (or an endpoint given with --ws), one browser
 * context for the whole run, cookies kept between runs in `storageFile`.
 * Returns { openAndExtract, close() }.
 */
async function openSession({ A, Parse, python, wsEndpoint, engine = "firefox", headless = false, serverOptions = {}, storageFile, log = () => {} }) {
  const pw = require("playwright-core");
  let server = null;
  if (!wsEndpoint) {
    server = await startCamoufoxServer({ python, options: { ...defaultServerOptions(), headless, ...serverOptions }, log });
    wsEndpoint = server.wsEndpoint;
  }
  let browser;
  try { browser = await pw[engine].connect(wsEndpoint, { timeout: 60000 }); }
  catch (e) {
    if (server) server.stop();
    if (/version/i.test(e.message)) {
      throw new Error("Playwright versions differ between Python (Camoufox) and Node.\n" +
        `  Python playwright: ${pythonPlaywrightVersion(python) || "?"}   Node playwright-core: ${nodePlaywrightVersion() || "?"}\n` +
        "  Fix: run scripts\\setup.ps1 again (it installs the matching playwright-core).\n" + e.message);
    }
    throw e;
  }
  const hasStorage = storageFile && fs.existsSync(storageFile);
  // viewport: null keeps Camoufox's own window size (part of its fingerprint).
  const context = await browser.newContext({ viewport: null, ...(hasStorage ? { storageState: storageFile } : {}) });

  async function readyFrame(page, site) {
    return page.evaluate(A.readWhenReady, A.readyOptions(site));
  }

  /** Same contract as background.js openAndExtract: { title, h1, text, url, google? } or throws { reason }. */
  async function openAndExtract(url, site) {
    const page = await context.newPage();
    try {
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: A.LOAD_TIMEOUT_MS });
      } catch (e) {
        if (/timeout/i.test(e.message)) throw Object.assign(new Error("page load timeout"), { reason: "timeout" });
        let host = "";
        try { host = new URL(url).hostname; } catch (e2) { /* keep empty */ }
        throw Object.assign(new Error(e.message), { reason: "blocked", evidence: `${host} · page could not be loaded (${String(e.message).split("\n")[0].slice(0, 100)})` });
      }
      // Chrome's "complete" = the load event. Prices are drawn later by JavaScript, so a page whose
      // trackers keep "load" waiting is still read: readWhenReady waits for the price block itself.
      await page.waitForLoadState("load", { timeout: A.LOAD_TIMEOUT_MS }).catch(() => {});
      let frame;
      try { frame = await readyFrame(page, site); }
      catch (e) {
        // The page navigated while we waited (a redirect): read the new page once.
        await page.waitForLoadState("load", { timeout: A.LOAD_TIMEOUT_MS }).catch(() => {});
        try { frame = await readyFrame(page, site); }
        catch (e2) {
          let where = "";
          try { where = new URL(page.url() || url).hostname; } catch (e3) { /* keep empty */ }
          throw Object.assign(new Error(e2.message), { reason: "blocked", evidence: `${where} · page could not be read (${String(e2.message).slice(0, 80)})` });
        }
      }
      frame.url = page.url() || url;
      if (A.REVIEW_SITES.length) log({ type: "warn", message: "AutoCore.REVIEW_SITES is set but the Camoufox collector does not open review pages" });
      return frame;
    } finally {
      await page.close().catch(() => {});
    }
  }

  async function close() {
    if (storageFile) {
      // Cookies only: context.storageState() also visits every origin for its localStorage, which
      // fails in Firefox when a tracker page never loads (NS_ERROR_ABORT, live 14 Dec 2026).
      try {
        fs.mkdirSync(path.dirname(storageFile), { recursive: true });
        const cookies = await context.cookies();
        fs.writeFileSync(storageFile, JSON.stringify({ cookies, origins: [] }));
      }
      catch (e) { log({ type: "warn", message: "could not keep cookies: " + e.message }); }
    }
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    if (server) server.stop();
  }

  return { openAndExtract, close, context };
}

module.exports = { ENDPOINT_RX, defaultServerOptions, openSession, startCamoufoxServer, pythonPlaywrightVersion, nodePlaywrightVersion, sameMinor, splitCommand, killTree };
