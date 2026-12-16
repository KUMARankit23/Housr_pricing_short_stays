// Local files: secrets from a .env file, the small state kept between runs, and a lock so a
// scheduled run and a run you start by hand never load pages at the same time.
"use strict";
const fs = require("node:fs");
const path = require("node:path");

/** KEY=value lines (quotes optional, # comments). Values are never printed. */
function readEnvFile(file) {
  const out = {};
  if (!file || !fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/**
 * The Apps Script web app URL. A bare deployment id (Deploy -> Manage deployments, "AKfycb...")
 * becomes https://script.google.com/macros/s/<id>/exec. A script (project) id ("1...") is NOT a
 * deployment id and would not work. Returns "" when the value is neither.
 */
function normalizeAppsScriptUrl(value) {
  const v = String(value || "").trim();
  if (!v) return "";
  if (/^AKfy[A-Za-z0-9_-]{20,}$/.test(v)) return `https://script.google.com/macros/s/${v}/exec`;
  try { const u = new URL(v); return u.protocol === "https:" || u.hostname === "127.0.0.1" ? u.toString() : ""; } catch (e) { return ""; }
}

/** Apps Script URL + token: the environment wins over the file. */
function loadSettings(envFile) {
  const file = readEnvFile(envFile);
  const raw = process.env.APPS_SCRIPT_URL || file.APPS_SCRIPT_URL || "";
  return {
    url: normalizeAppsScriptUrl(raw),
    rawUrl: raw,
    token: process.env.APPS_SCRIPT_TOKEN || file.APPS_SCRIPT_TOKEN || ""
  };
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fallback; }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** Take the run lock, or return the run holding it. */
function acquireLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { flag: "wx" });
      return { ok: true, release: () => { try { fs.unlinkSync(file); } catch (e) { /* gone */ } } };
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      const held = readJson(file, null);
      if (held && held.pid && alive(held.pid)) return { ok: false, held };
      try { fs.unlinkSync(file); } catch (e2) { /* raced */ }   // left by a run that was killed
    }
  }
  return { ok: false, held: readJson(file, null) };
}

/**
 * The live log bin/live.js shows on the Wi-Fi. start() empties it (call it once the run lock is held);
 * lines before that are dropped. A log that cannot be written never stops a run.
 */
function liveLog(file) {
  let on = false;
  return {
    start() { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, ""); on = true; } catch (e) { on = false; } },
    write(line) { if (on) try { fs.appendFileSync(file, line); } catch (e) { /* the run matters more */ } }
  };
}

module.exports = { readEnvFile, loadSettings, normalizeAppsScriptUrl, readJson, writeJson, acquireLock, alive, liveLog };
