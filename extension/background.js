// Background service worker: scheduled, hands-free price collection.
// Pure logic lives in auto_core.js (tested with `node --test extension/test/`).
importScripts("parse.js", "auto_core.js");

const A = self.AutoCore;
const ALARM_FULL = "auto-full";
const ALARM_TICK = "auto-tick";      // every minute: resume an interrupted queue / run due retries
const STATE_KEY = "auto";             // chrome.storage.local key holding all automation state

// State shape (kept small):
// { enabled, lastRunStart, lastRunEnd, nextRunAt, runError, running: {heartbeat, kind} | null,
//   queue: [item...], items: { "<property>|<site>": {property, city, site, url, status, reason, at, attempts, retryAt} } }

async function getState() {
  const s = (await chrome.storage.local.get(STATE_KEY))[STATE_KEY] || {};
  if (s.enabled === undefined) s.enabled = true;   // default ON
  s.items = s.items || {};
  s.queue = s.queue || [];
  return s;
}
async function setState(patch) {
  const s = await getState();
  const next = { ...s, ...patch };
  await chrome.storage.local.set({ [STATE_KEY]: next });
  return next;
}

// --- error handling: nothing in here may throw out of an event handler
async function logError(where, err) {
  try {
    const s = await getState();
    await chrome.storage.local.set({ [STATE_KEY]: { ...s, errors: A.appendError(s.errors, where, err, Date.now()) } });
  } catch (e) { /* storage itself failed: last resort is the console */ }
  try { console.error("[housr-auto]", where, err); } catch (e) {}
}
/** Wrap an async event handler so a failure is logged instead of killing the worker silently. */
const safe = (where, fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { await logError(where, e); }
};
self.addEventListener("unhandledrejection", (e) => { logError("unhandled", e && e.reason); });

async function ensureAlarms() {
  const s = await getState();
  if (!s.enabled) {
    await chrome.alarms.clear(ALARM_FULL);
    await chrome.alarms.clear(ALARM_TICK);
    await setState({ nextRunAt: null });
    return;
  }
  // One-shot alarm at the next window start (10:00 or 13:00 IST); re-armed after it fires.
  const next = A.nextWindowStart(Date.now());
  const full = await chrome.alarms.get(ALARM_FULL);
  if (!full || Math.abs(full.scheduledTime - next) > 60000) {
    await chrome.alarms.clear(ALARM_FULL);
    chrome.alarms.create(ALARM_FULL, { when: next });
  }
  if (!(await chrome.alarms.get(ALARM_TICK))) chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  const running = A.windowAt(Date.now());
  await setState({ nextRunAt: running && running.slot !== s.lastRunSlot ? Date.now() : next });
}

/** Start the scheduled run for the current window if it hasn't run yet (handles Chrome opened late). */
async function maybeStartScheduledRun() {
  const s = await getState();
  if (!s.enabled) return;
  if (inMemoryRunning || (s.running && !A.lockIsStale(s.running, Date.now()))) return;
  if (s.runStartRetryAt && Date.now() < s.runStartRetryAt) return;   // last start attempt failed; wait a bit
  const w = A.shouldStartScheduledRun(Date.now(), s.lastRunSlot);
  if (!w) return;
  await startFullRun(w.index === 1 ? "scheduled-1pm" : "scheduled-10am", w.slot);
  await ensureAlarms();
}

// --- keep the service worker alive while waiting (an extension API call resets the idle timer)
async function sleep(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, Math.min(15000, end - Date.now())));
    try { await chrome.runtime.getPlatformInfo(); } catch (e) {}
    await heartbeat();
  }
}

let inMemoryRunning = false;
async function heartbeat() {
  if (!inMemoryRunning) return;
  const s = await getState();
  if (s.running) await setState({ running: { ...s.running, heartbeat: Date.now() } });
}

// --- open a page in a background tab and read it like the popup does
function waitForComplete(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); clearInterval(poll); chrome.tabs.onUpdated.removeListener(onUpd); fn(v); };
    const onUpd = (id, info) => { if (id === tabId && info.status === "complete") finish(resolve); };
    const timer = setTimeout(() => finish(reject, Object.assign(new Error("timeout"), { reason: "timeout" })), timeoutMs);
    // poll as well (covers "complete" firing before the listener was attached) and keeps the worker alive
    const poll = setInterval(async () => {
      try { const t = await chrome.tabs.get(tabId); if (t.status === "complete") finish(resolve); }
      catch (e) { finish(reject, Object.assign(new Error("tab closed"), { reason: "tab_closed" })); }
    }, 5000);
    chrome.tabs.onUpdated.addListener(onUpd);
  });
}

// Runs INSIDE the hotel page: click the cheapest room's SELECT ROOM / BOOK NOW button.
function clickCheapestRoom() {
  const BTN = /^(SELECT ROOM|BOOK NOW|BOOK THIS NOW)$/i;
  const buttons = [...document.querySelectorAll("button, a")].filter((e) => BTN.test((e.innerText || "").trim()));
  let best = null;
  for (const b of buttons) {
    let c = b, block = "";
    for (let i = 0; i < 8 && c; i++) { c = c.parentElement; if (c && /taxes\s*&\s*fees/i.test(c.innerText || "")) { block = c.innerText; break; } }
    const m = /(?:₹\s*)?(?<![\d,.])([\d,]+(?:\.\d+)?)\s*\+\s*(?:₹\s*)?([\d,]+(?:\.\d+)?)\s*taxes/i.exec(block);
    if (!m) continue;
    const total = parseFloat(m[1].replace(/,/g, "")) + parseFloat(m[2].replace(/,/g, ""));
    if (!best || total < best.total) best = { b, total };
  }
  if (!best) return { clicked: false };
  best.b.scrollIntoView({ block: "center" });
  best.b.click();
  return { clicked: true, total: best.total };
}

async function readTab(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: false },
    func: () => ({ title: document.title, h1: (document.querySelector("h1") || {}).innerText || "", text: document.body ? document.body.innerText : "" })
  });
  const frame = (results || []).map((x) => x.result).filter(Boolean)[0] || {};
  const t = await chrome.tabs.get(tabId);
  frame.url = t.url || t.pendingUrl || "";
  return frame;
}

/** Click the cheapest room and wait for the booking review page in the same tab. */
async function openReviewPage(tabId) {
  let res;
  try {
    res = await chrome.scripting.executeScript({ target: { tabId, allFrames: false }, func: clickCheapestRoom });
  } catch (e) { return { reason: "review_click_failed" }; }
  const r = ((res || [])[0] || {}).result || {};
  if (!r.clicked) return { reason: "no_room_button" };
  const until = Date.now() + A.REVIEW_WAIT_MS;
  while (Date.now() < until) {
    await sleep(2500);
    let f;
    try { f = await readTab(tabId); } catch (e) { continue; }   // page is navigating
    if (self.Parse.REVIEW_TOTAL_RX.test(f.text || "")) return f;
    if (A.detectBlock(f.title, f.text) === "captcha") return { reason: "captcha" };
  }
  return { reason: "review_not_reached" };
}

async function openAndExtract(url, site) {
  let tab;
  try { tab = await chrome.tabs.create({ url, active: false }); }
  catch (e) {
    // Chrome is running without any window: open a minimized one for the run.
    try {
      const win = await chrome.windows.create({ url, state: "minimized", focused: false });
      tab = (win.tabs && win.tabs[0]) || (await chrome.tabs.query({ windowId: win.id }))[0];
    } catch (e2) { throw Object.assign(new Error(e2.message), { reason: "no_window" }); }
  }
  await setState({ openTabId: tab.id });
  try {
    await waitForComplete(tab.id, A.LOAD_TIMEOUT_MS);
    await sleep(A.SETTLE_MS);
    // Prices are drawn by JavaScript (and background tabs are slowed down), so keep
    // re-reading the page until a price block appears or PRICE_WAIT_MS passes.
    const read = async () => {
      try {
        return await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: false },
          func: () => ({
            title: document.title,
            h1: (document.querySelector("h1") || {}).innerText || "",
            text: document.body ? document.body.innerText : ""
          })
        });
      } catch (e) {
        // e.g. an error page or a host we have no permission for
        throw Object.assign(new Error(e.message), { reason: "blocked" });
      }
    };
    let results = await read();
    const waitUntil = Date.now() + A.PRICE_WAIT_MS;
    while (Date.now() < waitUntil) {
      const text = ((results || [])[0] || {}).result?.text || "";
      if (A.PRICE_READY_RX.test(text) || A.detectBlock("", text) === "captcha" || /sold\s*out/i.test(text)) break;
      await sleep(2500);
      results = await read();
    }
    const frame = (results || []).map((x) => x.result).filter(Boolean)[0] || {};
    const t = await chrome.tabs.get(tab.id);
    frame.url = t.url || t.pendingUrl || url;
    if (A.REVIEW_SITES.includes(site) && !self.Parse.isNotAvailable(frame.text, site) && !A.detectBlock(frame.title, frame.text)) {
      frame.review = await openReviewPage(tab.id);
    }
    return frame;
  } finally {
    try { await chrome.tabs.remove(tab.id); } catch (e) {}
    try { await setState({ openTabId: null }); } catch (e) {}
  }
}

/** Close a tab left open by a run that was interrupted (worker restarted mid-page). */
async function closeOrphanTab() {
  const s = await getState();
  if (!s.openTabId || inMemoryRunning || (s.running && !A.lockIsStale(s.running, Date.now()))) return;
  try { await chrome.tabs.remove(s.openTabId); } catch (e) {}
  await setState({ openTabId: null });
}

// --- runs
async function acquireLock(kind) {
  if (inMemoryRunning) return false;
  const s = await getState();
  if (s.running && !A.lockIsStale(s.running, Date.now())) return false;
  inMemoryRunning = true;
  await setState({ running: { kind, heartbeat: Date.now() } });
  // We now own the run: a tab recorded by a previous (killed) worker is an orphan. Close it first.
  if (s.openTabId) {
    try { await chrome.tabs.remove(s.openTabId); } catch (e) {}
    await setState({ openTabId: null });
  }
  return true;
}
async function releaseLock() {
  inMemoryRunning = false;
  await setState({ running: null });
}

async function startFullRun(kind, slot) {
  const { url, token } = await chrome.storage.local.get(["url", "token"]);
  const now = Date.now();
  if (!url || !token) {
    await setState({ lastRunStart: now, lastRunEnd: now, runError: "settings_missing: add the Apps Script URL and token in Settings", runStartRetryAt: now + A.RUN_START_RETRY_MINUTES * 60000 });
    return false;
  }
  let props;
  try { props = await A.fetchProperties(fetch.bind(self), url, token); }
  catch (e) {
    // Do not mark the window as done: try again in a few minutes while the window is open.
    await setState({ lastRunStart: now, lastRunEnd: Date.now(), runError: "Could not load the property list: " + String(e.message).slice(0, 120) + " · retrying in " + A.RUN_START_RETRY_MINUTES + " min", runStartRetryAt: Date.now() + A.RUN_START_RETRY_MINUTES * 60000 });
    await logError("properties", e);
    return false;
  }
  const work = A.buildItems(props);
  // Fresh run: every item gets a clean attempt counter; drop items no longer in the master.
  const items = {};
  for (const it of work) items[it.key] = { property: it.property, city: it.city, site: it.site, url: it.url, status: "pending", reason: "", at: null, attempts: 0, retryAt: null };
  const patch = { lastRunStart: now, lastRunEnd: null, runError: work.length ? null : "no_active_items", items, queue: work, lastRunKind: kind, runStartRetryAt: null };
  if (slot) patch.lastRunSlot = slot;
  await setState(patch);
  await drain();
  return true;
}

// Process the persisted queue, then any due retries. Safe to call repeatedly.
async function drain() {
  if (!(await acquireLock("drain"))) return;
  try {
    let first = true;
    for (;;) {
      const s = await getState();
      let next = s.queue[0];
      let fromQueue = true;
      if (!next) {
        if (!s.enabled) break;
        next = A.dueRetries(s.items, Date.now())[0];
        fromQueue = false;
      }
      if (!next) break;

      if (!first) await sleep(A.randomGapMs(null, A.policyAt(Date.now())));
      first = false;

      const { url, token } = await chrome.storage.local.get(["url", "token"]);
      const dates = A.istStayDates(Date.now());           // recomputed for every item
      let result;
      if (!url || !token) result = { ok: false, reason: "settings_missing" };
      else {
        try { result = await A.processItem(next, { openAndExtract, fetch: fetch.bind(self), Parse: self.Parse, token, postUrl: url, dates }); }
        catch (e) { result = { ok: false, reason: "error" }; await logError("item " + next.key, e); }
      }

      const cur = await getState();
      const prev = cur.items[next.key] || { property: next.property, city: next.city, site: next.site, url: next.url, attempts: 0 };
      const nowMs = Date.now();
      let rec = A.recordResult(prev, { ok: result.ok, reason: result.reason, action: result.action, nowMs, policy: A.policyAt(nowMs) });
      rec = A.limitRetryToWindow(rec, nowMs);   // retries must finish inside the window (by 1 PM / 4 PM)
      if (!cur.enabled && rec.status === "retry") rec = { ...rec, status: "failed", retryAt: null }; // no retries while switched off
      const items = { ...cur.items, [next.key]: { ...rec, checkin: dates.checkin } };
      const queue = fromQueue ? cur.queue.filter((q) => q.key !== next.key) : cur.queue;
      await setState({ items, queue, running: { kind: "drain", heartbeat: Date.now() } });
    }
    const s = await getState();
    if (!s.queue.length && s.lastRunEnd == null && s.lastRunStart) await setState({ lastRunEnd: Date.now() });
  } finally {
    await releaseLock();
  }
}

// --- events
chrome.runtime.onInstalled.addListener(safe("installed", async () => {
  // Extension (re)loaded: drop any half-finished queue from the old version so it cannot delay the next scheduled run.
  const s = await getState();
  if (s.queue && s.queue.length) await setState({ queue: [], running: null, lastRunEnd: Date.now(), runError: "previous run stopped because the extension was reloaded" });
  await ensureAlarms();
  await closeOrphanTab();
}));
chrome.runtime.onStartup.addListener(safe("startup", async () => { await closeOrphanTab(); await ensureAlarms(); await maybeStartScheduledRun(); }));

chrome.alarms.onAlarm.addListener(safe("alarm", async (alarm) => {
  const s = await getState();
  if (alarm.name === ALARM_FULL) {
    await maybeStartScheduledRun();
    await ensureAlarms();
  } else if (alarm.name === ALARM_TICK) {
    await closeOrphanTab();
    if (s.queue.length || (s.enabled && A.dueRetries(s.items, Date.now()).length)) await drain();
    else await maybeStartScheduledRun();   // catch up if Chrome/the computer woke up mid-window, or retry a failed start
    await ensureAlarms();                   // self-heal: recreate alarms if Chrome dropped them
  }
}));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("auto:")) return;
  (async () => { try {
    if (msg.type === "auto:runNow") {
      const s = await getState();
      if (inMemoryRunning || (s.running && !A.lockIsStale(s.running, Date.now()))) { sendResponse({ ok: false, error: "A run is already in progress" }); return; }
      sendResponse({ ok: true });
      await startFullRun("manual", null);
    } else if (msg.type === "auto:setEnabled") {
      const patch = { enabled: !!msg.enabled };
      if (!msg.enabled) {
        // Stop: drop the queue and pending retries (the item in flight finishes).
        const s = await getState();
        const items = {};
        for (const [k, v] of Object.entries(s.items)) items[k] = v.status === "retry" || v.status === "pending" ? { ...v, status: v.status === "retry" ? "failed" : "skipped", retryAt: null } : v;
        Object.assign(patch, { queue: [], items });
      }
      await setState(patch);
      await ensureAlarms();
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: "unknown message" });
    }
  } catch (e) { await logError("message " + msg.type, e); try { sendResponse({ ok: false, error: String(e.message || e) }); } catch (e2) {} } })();
  return true; // async response
});

// Also make sure alarms exist whenever the worker spins up (e.g. after an extension reload).
safe("boot", async () => { await ensureAlarms(); await closeOrphanTab(); })();
