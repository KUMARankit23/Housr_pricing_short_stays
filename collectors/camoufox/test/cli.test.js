"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseArgs } = require("../bin/collect.js");
const { readEnvFile, acquireLock, normalizeAppsScriptUrl } = require("../src/local.js");
const { splitCommand, sameMinor } = require("../src/browser.js");
const { writeCsv, describe } = require("../src/report.js");

test("defaults: everything, headed, cookies kept", () => {
  const o = parseArgs([]);
  assert.equal(o.scope, "everything");
  assert.equal(o.headless, false);
  assert.equal(o.cookies, true);
});

test("options are checked", () => {
  assert.equal(parseArgs(["--scope", "comps", "--limit", "3", "--sites", "makemytrip"]).limit, 3);
  assert.throws(() => parseArgs(["--scope", "nope"]), /--scope/);
  assert.throws(() => parseArgs(["--sites", "booking"]), /unknown site/);
  assert.throws(() => parseArgs(["--checkin", "2020-01-01"]), /180 days/);
  assert.throws(() => parseArgs(["--checkin", "14-12-2026"]), /YYYY-MM-DD/);
  assert.throws(() => parseArgs(["--limit"]), /needs a value/);
  assert.throws(() => parseArgs(["--bogus"]), /unknown option/);
});

test(".env file: quotes, comments, export", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "env-")), ".env");
  fs.writeFileSync(f, "# c\nAPPS_SCRIPT_URL=\"https://x/exec\"\nexport APPS_SCRIPT_TOKEN='abc'\nBAD LINE\n");
  assert.deepEqual(readEnvFile(f), { APPS_SCRIPT_URL: "https://x/exec", APPS_SCRIPT_TOKEN: "abc" });
  assert.deepEqual(readEnvFile(f + ".missing"), {});
});

test("run lock: one run at a time; a lock left by a dead process is taken over", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lock-")), "run.lock");
  const a = acquireLock(f);
  assert.equal(a.ok, true);
  assert.equal(acquireLock(f).ok, false);
  a.release();
  fs.writeFileSync(f, JSON.stringify({ pid: 2147483646, startedAt: "x" }));
  const b = acquireLock(f);
  assert.equal(b.ok, true);
  b.release();
});

test("python command with arguments, version match", () => {
  assert.deepEqual(splitCommand("py -3.12"), { cmd: "py", args: ["-3.12"] });
  assert.equal(sameMinor("1.62.0", "1.62.3"), true);
  assert.equal(sameMinor("1.62.0", "1.61.0"), false);
});

test("CSV and the console line", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "csv-"));
  const file = writeCsv(dir, "2026-12-14", Date.UTC(2026, 11, 14, 3, 30), [{ property: "A, \"B\"", final: 1780 }]);
  const text = fs.readFileSync(file, "utf8");
  assert.match(path.basename(file), /^run_2026-12-14_20261214_0900\.csv$/);
  assert.match(text, /"A, ""B"""/);
  assert.equal(describe({ ok: true, saves: [{ payload: { sold_out: "NO", after_discount: 1588, taxes: 192, final: 1780 } }] }), "₹1,588 + ₹192 = ₹1,780");
  assert.equal(describe({ ok: false, reason: "captcha" }), "captcha");
});

test("Apps Script URL: full URL kept, bare deployment id expanded, junk refused", () => {
  assert.equal(normalizeAppsScriptUrl("https://script.google.com/macros/s/AKfycbX/exec"), "https://script.google.com/macros/s/AKfycbX/exec");
  assert.equal(normalizeAppsScriptUrl(" AKfycbzAbCdEfGhIjKlMnOpQrStUv "), "https://script.google.com/macros/s/AKfycbzAbCdEfGhIjKlMnOpQrStUv/exec");
  assert.equal(normalizeAppsScriptUrl("1oPER4bjhyMwB8PIEmboVyaF5QGUxJoajeYA0eaMCEFvsb2JelxLSqflJ"), "", "a script id is not a deployment");
  assert.equal(normalizeAppsScriptUrl("not a url"), "");
  assert.equal(normalizeAppsScriptUrl("http://example.com/exec"), "");
});
