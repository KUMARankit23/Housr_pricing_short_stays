// Background service worker: price collection runs, started ONLY by "Run now" in the popup.
// There is no schedule: nothing starts a run by itself (no alarm, no catch-up on Chrome startup).
// A run's retries may continue up to AutoCore.RUN_WINDOW_MINUTES (4 h) after Run now was pressed.
// The 1-minute "auto-tick" alarm exists only while a run has work left (queue, retries, unsaved
// rows): it resumes the run after the worker restarts, runs due retries and saves rows.
// Pure logic lives in auto_core.js and scheduler.js (tested with `node --test extension/test/`).
importScripts("parse.js", "auto_core.js", "scheduler.js");

const A = self.AutoCore;
const Sched = self.Scheduler;
const ALARM_TICK = "auto-tick";      // every minute while a run has work: resume the queue / run due retries / save rows
const OLD_ALARMS = ["auto-full"];     // scheduled-run alarm of older versions: cleared on upgrade
const OLD_KEYS = ["enabled", "nextRunAt", "lastRunSlot", "runStartRetryAt", "lastRunKind"];   // state of older versions
const STATE_KEY = "auto";             // chrome.storage.local key holding all automation state

// State shape (kept small):
// { lastRunStart, lastRunEnd, runError, running: {heartbeat, kind} | null,
//   runWindow: { startMs, endMs, slot, label } (set by Run now; retries only inside it),
//   queue: [item...], items: { "<property>|<site>": {property, city, site, url, status, reason, at, attempts, retryAt} },
//   sitePace: { [site]: {readyAt, slowdown} }, siteCooldown: { [site]: untilMs },
//   outbox: [row waiting to be saved...] (see AutoCore outbox) }

async function getState() {
  const s = (await chrome.storage.local.get(STATE_KEY))[STATE_KEY] || {};
  s.items = s.items || {};
  s.queue = s.queue || [];
  s.outbox = s.outbox || [];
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

/**
 * Upgrade from the scheduled versions: remove their alarm and state keys (an old `enabled: false`
 * must never block Run now). Their leftover retries have no run window: the tick closes them off.
 */
async function migrate() {
  for (const name of OLD_ALARMS) await chrome.alarms.clear(name);
  const s = await getState();
  if (!OLD_KEYS.some((k) => k in s)) return;
  const next = { ...s };
  for (const k of OLD_KEYS) delete next[k];
  await chrome.storage.local.set({ [STATE_KEY]: next });
}

/** The 1-minute tick exists only while a run has work left; re-created if Chrome dropped it. */
async function ensureTick() {
  const s = await getState();
  if (A.runWorkPending(s, Date.now())) {
    if (!(await chrome.alarms.get(ALARM_TICK))) chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  } else {
    await chrome.alarms.clear(ALARM_TICK);
  }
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
let starting = false;   // Run now is preparing a run (loading the property list, no lock held yet)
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
    // Check now and poll as well: covers "complete" firing before the listener was attached, and
    // keeps the worker alive.
    const check = async () => {
      try { const t = await chrome.tabs.get(tabId); if (t.status === "complete") finish(resolve); }
      catch (e) { finish(reject, Object.assign(new Error("tab closed"), { reason: "tab_closed" })); }
    };
    const poll = setInterval(check, 1000);
    chrome.tabs.onUpdated.addListener(onUpd);
    check();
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
    // Prices are drawn by JavaScript after "complete". Read the page inside the tab as soon as the
    // price block (or a sold-out / captcha notice) is there and the page has stopped changing.
    // OTA pages must also show the hotel name, so a real sold-out page is never mistaken for a
    // dead listing (which has no name at all).
    const readReady = async () => {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: false },
        func: A.readWhenReady,
        args: [A.readyOptions(site)]
      });
      const r = (results || []).map((x) => x.result).filter(Boolean)[0];
      if (!r) throw new Error("page gave no result");
      return r;
    };
    let frame;
    try { frame = await readReady(); }
    catch (e) {
      // The page navigated while we waited (e.g. a redirect): read the new page once. Still
      // failing means an error page or a host we have no permission for.
      await waitForComplete(tab.id, A.LOAD_TIMEOUT_MS);
      try { frame = await readReady(); }
      catch (e2) {
        let where = "";
        try { const t = await chrome.tabs.get(tab.id); where = new URL(t.url || t.pendingUrl || url).hostname; } catch (e3) {}
        throw Object.assign(new Error(e2.message), { reason: "blocked", evidence: `${where} · page could not be read (${String(e2.message).slice(0, 80)})` });
      }
    }
    await heartbeat();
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

/**
 * Prepare a new run (Run now): load the property list and comp sets, reset the items, open the
 * run window. Returns { ok: true } or { ok: false, error }. A start that fails is NOT retried
 * by itself: the user presses Run now again.
 */
async function startFullRun(scope = "all") {
  scope = A.normalizeScope(scope);
  const { url, token } = await chrome.storage.local.get(["url", "token"]);
  const now = Date.now();
  if (!url || !token) {
    const runError = "settings_missing: add the Apps Script URL and token in Settings, then press Run now again";
    await setState({ lastRunStart: now, lastRunEnd: now, runError });
    return { ok: false, error: runError };
  }
  let props;
  try { props = await A.fetchProperties(fetch.bind(self), url, token); }
  catch (e) {
    const runError = "Could not load the property list: " + String(e.message).slice(0, 120) + " · press Run now to try again";
    await setState({ lastRunStart: now, lastRunEnd: Date.now(), runError });
    await logError("properties", e);
    return { ok: false, error: runError };
  }
  // Comp sets are optional: if they cannot be loaded, Housr prices are still collected. A run of
  // our prices only does not need them.
  let comps = null;
  if (scope !== "own" && scope !== "google") {
    try { comps = await A.fetchCompSets(fetch.bind(self), url, token); }
    catch (e) {
      await logError("compSets", e);
      if (scope === "comps") {
        const runError = "Could not load the competitor list: " + String(e.message).slice(0, 120) + " · press the button again";
        await setState({ lastRunStart: now, lastRunEnd: Date.now(), runError, runScope: scope });
        return { ok: false, error: runError };
      }
    }
  }
  // Google stars are their own run ("google"): no MakeMyTrip/Goibibo page, so it can run any time.
  const google = scope === "google" ? A.googleItems(props) : [];
  // Competitors in rotation: this run reads one group of comp sets (A.COMP_GROUPS runs = all of them).
  const prev = await getState();
  const compGroup = (Number(prev.compGroupNext) || 0) % A.COMP_GROUPS;
  let work = A.filterScope(A.buildItems(props, A.pickCompGroup(comps, compGroup)), scope).concat(google);
  // Once a day: pages already saved for tonight (a price or "sold out") are not loaded again, so a
  // second run after a block, or a re-run later the same day, only fetches what is missing. Google
  // stars count when saved today. If a check fails, those pages are simply loaded (as before).
  const { checkin } = A.istStayDates(now);
  const saved = {};
  const kinds = new Set(work.map((it) => (it.kind === "comp" ? "comp" : it.site === A.GOOGLE_SITE ? "google" : "own")));
  if (kinds.has("own")) {
    try { saved.own = A.savedOwnKeys(await A.fetchOwnPricing(fetch.bind(self), url, token, { checkin }), checkin); }
    catch (e) { await logError("pricing (skip already saved)", e); }
  }
  if (kinds.has("comp")) {
    try {
      saved.comp = new Set();
      for (const site of A.COMP_RUN_SITES) {
        for (const k of A.savedCompKeys(await A.fetchCompPricing(fetch.bind(self), url, token, { checkin, site }), checkin)) saved.comp.add(k);
      }
    } catch (e) { saved.comp = null; await logError("compPricing (skip already saved)", e); }
  }
  if (kinds.has("google")) {
    try { saved.google = A.savedGoogleKeys(await A.fetchRatings(fetch.bind(self), url, token), checkin); }
    catch (e) { await logError("reviews (skip already saved)", e); }
  }
  const skip = A.skipSaved(work, saved);
  // Our Goibibo pages: once a week per property (see A.goibiboDue); if the check fails, all are read.
  let goibiboWeekly = 0;
  if (skip.work.some((it) => it.kind !== "comp" && it.site === "goibibo")) {
    try {
      const due = A.goibiboDue(work, await A.fetchOwnGoibibo(fetch.bind(self), url, token, { checkin }), checkin);
      const before = skip.work.length;
      skip.work = skip.work.filter((it) => it.kind === "comp" || it.site !== "goibibo" || due.has(it.property));
      goibiboWeekly = before - skip.work.length;
    } catch (e) { await logError("pricing goibibo (weekly check)", e); }
  }
  // Our Housr pages, our MakeMyTrip, competitors, then our Goibibo last (see A.orderForRun).
  work = A.orderForRun(skip.work);
  const skippedSaved = { ...skip.skipped, goibiboWeekly };
  const compSkipped = skippedSaved.comp;
  const skippedTotal = skippedSaved.own + skippedSaved.comp + skippedSaved.google + goibiboWeekly;
  // Fresh run: every item gets a clean attempt counter; drop items no longer in the master.
  const items = {};
  for (const it of work) {
    items[it.key] = { property: it.property, city: it.city, site: it.site, url: it.url, status: "pending", reason: "", at: null, attempts: 0, retryAt: null };
    for (const k of A.COMP_FIELDS) if (it[k] !== undefined) items[it.key][k] = it[k];
  }
  // Rested sites (no MakeMyTrip/Goibibo page for 3 h) get the moderate pace; otherwise the safe one.
  const lastOtaPageAt = A.lastOtaPage(prev);
  const runMode = A.runModeAt(lastOtaPageAt, now);
  // sitePace resets: a slowdown after a block lasts for one run only. The run window starts now:
  // retries of this run may happen until RUN_WINDOW_MINUTES from now.
  await setState({ lastRunStart: now, lastRunEnd: null, runError: work.length || skippedTotal ? null : "no_active_items", items, queue: work, sitePace: {}, runWindow: A.makeRunWindow(now), runScope: scope, runMode, otaBlocks: 0, lastOtaPageAt, compGroup, compSkipped, skippedSaved });
  await ensureTick();
  return { ok: true };
}

// Send captured rows from the outbox to the sheet, oldest first: until `deadlineMs`, at most
// `limit` rows. Runs only inside drain (which holds the lock), so it is the only writer.
async function flushOutbox(deadlineMs, limit = Infinity) {
  for (let sent = 0; sent < limit && Date.now() < deadlineMs; sent++) {
    const s = await getState();
    const entry = A.outboxNext(s.outbox, Date.now());
    if (!entry) return;
    const { url } = await chrome.storage.local.get(["url"]);
    const result = url
      ? await A.postCapture(fetch.bind(self), url, entry.payload, entry.bestEffort ? { attempts: 1 } : {})
      : { ok: false, reason: "settings_missing", transient: true };
    const cur = await getState();
    const nowMs = Date.now();
    const { outbox, done } = A.outboxAfterSend(cur.outbox, entry.id, result, nowMs);
    if (outbox === cur.outbox) return;   // row already gone (cannot happen with one writer; never spin)
    if (done && !done.ok && !entry.bestEffort) await logError("save " + entry.key, new Error("the sheet did not accept the row"));
    await setState({ outbox, items: A.applySaveResult(cur, done, nowMs), running: { kind: "drain", heartbeat: nowMs } });
  }
}

// Process the persisted queue and the run's retries. Each site keeps its own pace (scheduler.js):
// while one site rests, pages of the other sites are loaded and captured rows are saved.
// Safe to call repeatedly.
async function drain() {
  if (!(await acquireLock("drain"))) return;
  try {
    {
      // Once the run window has closed, its retries (e.g. held back by a site cooldown) are closed
      // off, and so is the queue of an interrupted run (Chrome closed or computer asleep mid-run):
      // it is never resumed hours or days later. A run still loading pages finishes its first pass.
      const s0 = await getState();
      const closed = A.closeExpiredRun(s0, Date.now());
      if (closed.items !== s0.items || closed.queue !== s0.queue) await setState(closed);
    }
    for (;;) {
      const s = await getState();
      const planAt = Date.now();
      const plan = Sched.planNext({
        shared: A.policyAt(planAt, s.runWindow, s.runMode).shared !== false,
        queue: s.queue,
        retries: A.pendingRetries(s.items),
        pace: s.sitePace || {},
        cooldowns: s.siteCooldown || {},
        nowMs: planAt,
        // Retries belong to the run window (closed after 4 h or by Stop run).
        retriesAllowed: !!A.windowAt(planAt, s.runWindow)
      });
      if (!plan.next) {
        // Nothing may load yet. A short rest (site pace) is spent saving rows, then waiting. A long
        // one (site paused after a block, retry in 10-20 min) is left to the 1-minute alarm.
        if (plan.readyAt == null || plan.readyAt - planAt > Sched.MAX_INLINE_WAIT_MS) break;
        await flushOutbox(plan.readyAt - A.SAVE_BUDGET_MS);
        if (plan.readyAt > Date.now()) await sleep(plan.readyAt - Date.now());
        continue;
      }
      // A row that has waited too long goes before the next page (pages may never leave a rest).
      if (A.outboxOverdue(s.outbox, planAt)) { await flushOutbox(Infinity, 1); continue; }

      const { next, fromQueue } = plan;
      const { url, token } = await chrome.storage.local.get(["url", "token"]);
      const dates = A.istStayDates(Date.now());           // recomputed for every item
      const pageStart = Date.now();
      let result;
      if (!url || !token) result = { ok: false, reason: "settings_missing" };
      else {
        try { result = await A.captureItem(next, { openAndExtract, Parse: self.Parse, token, dates, runId: s.lastRunStart }); }
        catch (e) { result = { ok: false, reason: "error" }; await logError("item " + next.key, e); }
      }

      const cur = await getState();
      const prev = cur.items[next.key] || { ...next, attempts: 0 };
      // Several "listing removed" pages in a row on one site = the site is blocking us. A link that
      // was already "listing removed" earlier in this run is just a dead link.
      const knownDead = prev.reason === "listing_unavailable" && result.reason === "listing_unavailable";
      result = Sched.classifyResult(cur.sitePace, next.site, result, { knownDead });
      const nowMs = Date.now();
      let rec = A.recordResult(prev, { ok: result.ok, reason: result.reason, action: result.action, nowMs, policy: A.policyAt(nowMs, cur.runWindow, cur.runMode) });
      rec = A.limitRetryToWindow(rec, nowMs, cur.runWindow);   // retries must finish inside the run window
      let items = { ...cur.items, [next.key]: { ...rec, checkin: dates.checkin } };
      let queue = fromQueue ? cur.queue.filter((q) => q.key !== next.key) : cur.queue;
      const outbox = result.ok ? A.outboxAdd(cur.outbox, result.saves, { key: next.key, runId: cur.lastRunStart, nowMs }) : (cur.outbox || []);
      const blocked = A.BLOCK_REASONS.includes(result.reason);
      const ota = A.OTA_SITES.includes(next.site);
      // A fast run that MakeMyTrip/Goibibo blocks anyway finishes at the safe pace.
      const runMode = blocked && ota ? "safe" : cur.runMode;
      // The page's lane rests for its gap from now, longer after a block; Housr's own site carries on.
      const sitePace = Sched.afterPage(cur.sitePace, next.site, nowMs, { blocked, reason: knownDead ? undefined : result.reason, policy: A.policyAt(nowMs, cur.runWindow, runMode), startMs: pageStart });
      // A block always pauses MakeMyTrip + Goibibo together (their shared lane).
      const lane = Sched.laneOf(next.site);
      const otaBlocks = (cur.otaBlocks || 0) + (blocked && ota ? 1 : 0);
      const blocks = ota ? otaBlocks : Sched.blocksOf(sitePace, next.site);
      const siteCooldown = A.updateCooldowns(cur.siteCooldown, next.site, result, nowMs, { key: lane, minutes: Sched.cooldownMinutes(blocks) });
      if (blocked) {
        const detail = `${result.reason} on ${next.key}${cur.runMode === "fast" && runMode === "safe" ? " · fast run switched to the safe pace" : ""}${result.evidence ? " · " + result.evidence : ""}`;
        // Google: stop at its first block (never retry into its "unusual traffic" page).
        if (blocks >= Sched.MAX_BLOCKS_PER_RUN || next.site === A.GOOGLE_SITE) {
          // Third block in this run: stop loading this lane's pages until the next Run now.
          ({ queue, items } = Sched.dropLane(queue, items, lane, "site_blocked"));
          await logError(`site stopped for this run (${lane}, block ${blocks})`, new Error(detail));
        } else {
          await logError(`site paused ${Sched.cooldownMinutes(blocks)} min (${lane}, block ${blocks})`, new Error(detail));
        }
        // Goibibo blocked: its remaining pages are not waited for; the dashboard shows them as a
        // range from MakeMyTrip. (The pause above still protects MakeMyTrip retries.)
        if (next.site === "goibibo") ({ queue, items } = A.dropGoibibo(queue, items));
      }
      await setState({ items, queue, outbox, siteCooldown, sitePace, runMode, otaBlocks, ...(ota ? { lastOtaPageAt: pageStart } : {}), running: { kind: "drain", heartbeat: Date.now() } });
    }
    // Pages done (or waiting for a later retry): save whatever is due now.
    await flushOutbox(Infinity);
    const s = await getState();
    if (!s.queue.length && s.lastRunEnd == null && s.lastRunStart) await setState({ lastRunEnd: Date.now(), compGroupNext: A.nextCompGroup(s.compGroup, s.items) });
  } finally {
    await releaseLock();
    try { await ensureTick(); } catch (e) { await logError("tick", e); }   // self-heal, or clear when the run is done
  }
}

/** Stop run: drop the queue and pending retries and close the run window (the page in flight finishes). */
async function stopRun() {
  const s = await getState();
  const now = Date.now();
  const items = {};
  for (const [k, v] of Object.entries(s.items)) items[k] = v.status === "retry" || v.status === "pending" ? { ...v, status: v.status === "retry" ? "failed" : "skipped", retryAt: null } : v;
  const active = s.queue.length || Object.values(s.items).some((v) => v.status === "retry" || v.status === "pending");
  const runWindow = s.runWindow ? { ...s.runWindow, endMs: Math.min(s.runWindow.endMs, now) } : null;
  await setState({ queue: [], items, runWindow, ...(active ? { runError: "stopped with Stop run", lastRunEnd: s.lastRunEnd || now } : {}) });
  await ensureTick();   // keeps ticking only while captured rows still wait to be saved
}

// --- events
chrome.runtime.onInstalled.addListener(safe("installed", async () => {
  // Extension (re)loaded: drop any half-finished queue from the old version (it is not resumed).
  const s = await getState();
  if (s.queue && s.queue.length) await setState({ queue: [], running: null, lastRunEnd: Date.now(), runError: "previous run stopped because the extension was reloaded" });
  await migrate();
  await ensureTick();
  await closeOrphanTab();
}));
// Chrome started: never starts a run. A run interrupted inside its window resumes on the tick.
chrome.runtime.onStartup.addListener(safe("startup", async () => { await migrate(); await closeOrphanTab(); await ensureTick(); }));

chrome.alarms.onAlarm.addListener(safe("alarm", async (alarm) => {
  if (OLD_ALARMS.includes(alarm.name)) { await chrome.alarms.clear(alarm.name); return; }   // left over from a scheduled version: never runs
  if (alarm.name !== ALARM_TICK) return;
  await closeOrphanTab();
  const s = await getState();
  const now = Date.now();
  // Only work belonging to a run the user started: its queue, its due retries, its unsaved rows.
  // drain() also closes off retries and queue once the run window has ended.
  const retriesDue = A.windowAt(now, s.runWindow) && A.dueRetries(s.items, now).length;
  const expired = A.closeExpiredRun(s, now);
  if (s.queue.length || retriesDue || A.outboxNext(s.outbox, now) || expired.items !== s.items) await drain();
  await ensureTick();   // clears itself when the run has nothing left
}));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("auto:")) return;
  const reply = (r) => { try { sendResponse(r); } catch (e) { /* popup already closed */ } };
  (async () => { try {
    if (msg.type === "auto:runNow") {
      const s = await getState();
      if (starting || inMemoryRunning || (s.running && !A.lockIsStale(s.running, Date.now()))) { reply({ ok: false, error: "A run is already in progress" }); return; }
      starting = true;
      try {
        const res = await startFullRun(msg.scope);
        reply(res);
        if (res.ok) await drain();
      } finally { starting = false; }
    } else if (msg.type === "auto:stop") {
      await stopRun();
      reply({ ok: true });
    } else {
      reply({ ok: false, error: "unknown message" });
    }
  } catch (e) { await logError("message " + msg.type, e); reply({ ok: false, error: String(e.message || e) }); } })();
  return true; // async response
});

// Whenever the worker spins up (e.g. after an extension reload or a restart mid-run): clear old
// scheduled alarms, re-create the tick if a run still has work, close a tab left behind.
safe("boot", async () => { await migrate(); await ensureTick(); await closeOrphanTab(); })();
