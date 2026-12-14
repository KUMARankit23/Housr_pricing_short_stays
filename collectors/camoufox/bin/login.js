#!/usr/bin/env node
// Optional: sign in to MakeMyTrip / Goibibo once in the Camoufox window, so runs read the prices a
// signed-in guest sees (the extension used your Chrome, which was signed in). The cookies are kept
// in state/cookies.json on this computer only and used by every later run.
//
//   npm run login
"use strict";
const path = require("node:path");
const readline = require("node:readline");
const { A, Parse } = require("../src/core.js");
const { openSession } = require("../src/browser.js");
const { acquireLock, readJson } = require("../src/local.js");

const ROOT = path.join(__dirname, "..");
const STORAGE_FILE = path.join(ROOT, "state", "cookies.json");

async function main() {
  const python = (() => { const i = process.argv.indexOf("--python"); return i > 0 ? process.argv[i + 1] : process.env.CAMOUFOX_PYTHON || readJson(path.join(ROOT, "state", "config.json"), {}).python || ""; })();
  const lock = acquireLock(path.join(ROOT, "state", "run.lock"));
  if (!lock.ok) { console.error("A run is going; sign in after it has finished."); return 3; }
  let session;
  try {
    session = await openSession({ A, Parse, python, headless: false, storageFile: STORAGE_FILE });
    for (const url of ["https://www.makemytrip.com/", "https://www.goibibo.com/"]) {
      const page = await session.context.newPage();
      await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => {});
    }
    console.log("Sign in on the MakeMyTrip and Goibibo tabs in the Camoufox window.");
    console.log("When you are done, come back here and press Enter (the window then closes).");
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await new Promise((r) => rl.question("", () => { rl.close(); r(); }));
    return 0;
  } catch (e) {
    console.error(e && e.message ? e.message : e);
    return 2;
  } finally {
    if (session) { await session.close(); console.log("Cookies kept in " + STORAGE_FILE); }
    lock.release();
  }
}

main().then((c) => { process.exitCode = c; });
