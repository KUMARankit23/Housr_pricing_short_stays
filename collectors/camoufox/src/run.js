// One collection run: the extension's startFullRun + drain (extension/background.js), with the
// browser, clock, network and log injected. Chrome storage becomes an in-memory state object;
// the 1-minute alarm becomes an inline wait (this is a process that runs until the run is done).
//
// deps: {
//   A, Sched, Parse,                     extension modules (src/core.js)
//   fetch,                               fetch(url, init) for the Apps Script web app
//   url, token,                          Apps Script web app URL and token
//   openAndExtract(url, site),           load a page, wait for it, return { title, h1, text, url, google? }
//   now(), sleep(ms),                    clock (tests use a fake one)
//   log(event),                          progress events (see report.js)
//   dryRun,                              true: rows are printed, never sent
//   shouldStop(),                        true once the user asked to stop (Ctrl+C)
// }
"use strict";

const pad = (n) => String(n).padStart(2, "0");

/** Night to read: a fixed --checkin, or tonight in IST (recomputed per page, like the extension). */
function datesFor(A, fixedCheckin, nowMs) {
  if (!fixedCheckin) return A.istStayDates(nowMs);
  return { checkin: fixedCheckin, checkout: A.addDaysIso(fixedCheckin, 1) };
}

/**
 * Load the property list, comp sets and what is already saved, and build the run.
 * opts: { scope, checkin, noSkip, sites, limit }
 * persisted: { lastOtaPageAt, compGroupNext } from earlier runs.
 * Returns { ok: true, state } or { ok: false, error }.
 */
async function prepareRun(deps, opts, persisted = {}) {
  const { A } = deps;
  // "everything" = the extension's "all" run plus the Google stars run, in one browser session.
  const everything = opts.scope === "everything";
  const scope = everything ? "all" : A.normalizeScope(opts.scope);
  const now = deps.now();
  const fetchFn = deps.fetch;
  const { url, token } = deps;
  if (!url || !token) return { ok: false, error: "settings_missing: APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN are needed (environment or --env-file)" };

  let props;
  try { props = await A.fetchProperties(fetchFn, url, token); }
  catch (e) { return { ok: false, error: "Could not load the property list: " + String(e.message).slice(0, 160) }; }

  let comps = null;
  if (scope !== "own" && scope !== "google") {
    try { comps = await A.fetchCompSets(fetchFn, url, token); }
    catch (e) {
      deps.log({ type: "warn", message: "Could not load comp sets: " + String(e.message).slice(0, 160) });
      if (scope === "comps") return { ok: false, error: "Could not load the competitor list: " + String(e.message).slice(0, 160) };
    }
  }

  const google = scope === "google" || everything ? A.googleItems(props) : [];
  const compGroup = (Number(persisted.compGroupNext) || 0) % A.COMP_GROUPS;
  let work = A.filterScope(A.buildItems(props, A.pickCompGroup(comps, compGroup)), scope).concat(google);
  if (opts.sites && opts.sites.length) work = work.filter((it) => opts.sites.includes(it.site));
  if (opts.properties && opts.properties.length) {
    const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const names = [...new Set(work.map((it) => it.property))];
    const missing = opts.properties.filter((t) => !names.some((n) => norm(n).includes(norm(t))));
    if (missing.length) return { ok: false, error: `--properties: no property matches ${missing.join(", ")}. Properties: ${names.join("; ")}` };
    work = work.filter((it) => opts.properties.some((t) => norm(it.property).includes(norm(t))));
    deps.log({ type: "info", message: "Properties: " + [...new Set(work.map((it) => it.property))].join("; ") });
  }

  const { checkin } = datesFor(A, opts.checkin, now);
  const saved = {};
  // Tonight's rows already in the sheet: used to skip saved pages and, with --no-skip, to show the
  // sheet's reading next to ours (a side-by-side check of the two collectors).
  const sheet = {};
  const keepNewest = (key, r) => { const cur = sheet[key]; if (!cur || String(r.captured_at || "") >= String(cur.captured_at || "")) sheet[key] = r; };
  const kinds = new Set(work.map((it) => (it.kind === "comp" ? "comp" : it.site === A.GOOGLE_SITE ? "google" : "own")));
  if (kinds.has("own")) {
    try {
      const rows = await A.fetchOwnPricing(fetchFn, url, token, { checkin });
      saved.own = A.savedOwnKeys(rows, checkin);
      for (const r of rows || []) if (r && r.property && r.site && String(r.checkin || "").slice(0, 10) === checkin) keepNewest(A.itemKey(String(r.property).trim(), r.site), r);
    } catch (e) { deps.log({ type: "warn", message: "pricing (tonight's saved rows): " + e.message }); }
  }
  if (kinds.has("comp")) {
    try {
      saved.comp = new Set();
      for (const site of A.COMP_RUN_SITES) {
        const rows = await A.fetchCompPricing(fetchFn, url, token, { checkin, site });
        for (const k of A.savedCompKeys(rows, checkin)) saved.comp.add(k);
        for (const r of rows || []) if (r && r.comp_id && String(r.checkin || "").slice(0, 10) === checkin) keepNewest(A.compKey(r.comp_id, r.site), r);
      }
    } catch (e) { saved.comp = null; deps.log({ type: "warn", message: "compPricing (tonight's saved rows): " + e.message }); }
  }
  if (kinds.has("google")) {
    try {
      const rows = await A.fetchRatings(fetchFn, url, token);
      saved.google = A.savedGoogleKeys(rows, checkin);
      for (const r of rows || []) if (r && r.site === A.GOOGLE_SITE && r.property) sheet[A.googleKey(String(r.property).trim())] = r;
    } catch (e) { deps.log({ type: "warn", message: "reviews (tonight's saved rows): " + e.message }); }
  }
  let skipped = { own: 0, comp: 0, google: 0 };
  let goibiboWeekly = 0;
  if (!opts.noSkip) {
    // Same as the extension: pages already saved for the night are not loaded again.
    const skip = A.skipSaved(work, saved);
    skipped = skip.skipped;
    // Our Goibibo pages: once a week per property (A.goibiboDue).
    if (skip.work.some((it) => it.kind !== "comp" && it.site === "goibibo")) {
      try {
        const due = A.goibiboDue(work, await A.fetchOwnGoibibo(fetchFn, url, token, { checkin }), checkin);
        const before = skip.work.length;
        skip.work = skip.work.filter((it) => it.kind === "comp" || it.site !== "goibibo" || due.has(it.property));
        goibiboWeekly = before - skip.work.length;
      } catch (e) { deps.log({ type: "warn", message: "pricing goibibo (weekly check): " + e.message }); }
    }
    work = skip.work;
  }
  work = A.orderForRun(work);
  if (opts.limit > 0) work = work.slice(0, opts.limit);

  const items = {};
  for (const it of work) {
    items[it.key] = { property: it.property, city: it.city, site: it.site, url: it.url, status: "pending", reason: "", at: null, attempts: 0, retryAt: null };
    for (const k of A.COMP_FIELDS) if (it[k] !== undefined) items[it.key][k] = it[k];
  }
  const lastOtaPageAt = persisted.lastOtaPageAt || null;
  const runMode = A.runModeAt(lastOtaPageAt, now);
  const state = {
    scope: everything ? "everything" : scope, checkin, fixedCheckin: opts.checkin || null,
    lastRunStart: now, lastRunEnd: null, items, queue: work, outbox: [], sitePace: {}, siteCooldown: {},
    runWindow: A.makeRunWindow(now), runMode, otaBlocks: 0, lastOtaPageAt, compGroup,
    skippedSaved: { ...skipped, goibiboWeekly }, sheet, errors: [], stopped: false
  };
  return { ok: true, state };
}

/** Send rows from the outbox until `deadlineMs`, at most `limit` rows. */
async function flushOutbox(deps, s, deadlineMs, limit = Infinity) {
  const { A } = deps;
  for (let sent = 0; sent < limit && deps.now() < deadlineMs; sent++) {
    const entry = A.outboxNext(s.outbox, deps.now());
    if (!entry) return;
    const result = deps.dryRun
      ? { ok: true, action: A.saveAction(entry.payload) }
      : await A.postCapture(deps.fetch, deps.url, entry.payload, entry.bestEffort ? { attempts: 1 } : {});
    if (deps.dryRun) deps.log({ type: "dry_row", payload: entry.payload });
    const nowMs = deps.now();
    const { outbox, done } = A.outboxAfterSend(s.outbox, entry.id, result, nowMs);
    if (outbox === s.outbox) return;
    if (done && !done.ok && !entry.bestEffort) logError(deps, s, "save " + entry.key, "the sheet did not accept the row");
    s.items = A.applySaveResult(s, done, nowMs);
    s.outbox = outbox;
    if (done && !entry.bestEffort) deps.log({ type: "saved_row", key: entry.key, ok: done.ok, item: s.items[entry.key] });
  }
}

function logError(deps, s, where, message) {
  s.errors = deps.A.appendError(s.errors, where, { message }, deps.now());
  deps.log({ type: "error", where, message });
}

/** Stop: drop the queue and pending retries and close the run window (as the popup's Stop run). */
function stopRun(deps, s) {
  const now = deps.now();
  for (const [k, v] of Object.entries(s.items)) {
    if (v.status === "retry" || v.status === "pending") s.items[k] = { ...v, status: v.status === "retry" ? "failed" : "skipped", retryAt: null, reason: v.reason || "stopped" };
  }
  s.queue = [];
  if (s.runWindow) s.runWindow = { ...s.runWindow, endMs: Math.min(s.runWindow.endMs, now) };
  s.stopped = true;
}

/** Wait until `untilMs`, saving rows meanwhile; returns early when a stop is asked for. */
async function restUntil(deps, s, untilMs) {
  const { A } = deps;
  await flushOutbox(deps, s, untilMs - A.SAVE_BUDGET_MS);
  while (deps.now() < untilMs && !deps.shouldStop()) await deps.sleep(Math.min(1000, untilMs - deps.now()));
}

/**
 * Load every page of the run, with the extension's pacing, retries, block pauses and outbox.
 * Mutates and returns `s`.
 */
async function drain(deps, s) {
  const { A, Sched, Parse } = deps;
  const total = s.queue.length;
  let done = 0;
  let longWaitLogged = null;
  for (;;) {
    if (deps.shouldStop() && !s.stopped) { stopRun(deps, s); deps.log({ type: "stopping" }); }
    const closed = A.closeExpiredRun(s, deps.now());
    s.queue = closed.queue; s.items = closed.items;

    const planAt = deps.now();
    const plan = Sched.planNext({
      shared: A.policyAt(planAt, s.runWindow, s.runMode).shared !== false,
      queue: s.queue,
      retries: A.pendingRetries(s.items),
      pace: s.sitePace,
      cooldowns: s.siteCooldown,
      nowMs: planAt,
      retriesAllowed: !!A.windowAt(planAt, s.runWindow)
    });
    if (!plan.next) {
      if (plan.readyAt == null) break;                 // nothing left to load
      if (plan.readyAt - planAt > Sched.MAX_INLINE_WAIT_MS && longWaitLogged !== plan.readyAt) {
        longWaitLogged = plan.readyAt;
        deps.log({ type: "waiting", untilMs: plan.readyAt, minutes: Math.round((plan.readyAt - planAt) / 60000) });
      }
      await restUntil(deps, s, plan.readyAt);
      continue;
    }
    if (A.outboxOverdue(s.outbox, planAt)) { await flushOutbox(deps, s, Infinity, 1); continue; }

    const { next, fromQueue } = plan;
    const dates = datesFor(A, s.fixedCheckin, deps.now());
    const pageStart = deps.now();
    if (fromQueue) done++;
    deps.log({ type: "page_start", item: next, n: done, total, retry: !fromQueue });
    let result;
    try { result = await A.captureItem(next, { openAndExtract: deps.openAndExtract, Parse, token: deps.token, dates, runId: s.lastRunStart }); }
    catch (e) { result = { ok: false, reason: "error" }; logError(deps, s, "item " + next.key, e && e.message); }

    const prev = s.items[next.key] || { ...next, attempts: 0 };
    const knownDead = prev.reason === "listing_unavailable" && result.reason === "listing_unavailable";
    result = Sched.classifyResult(s.sitePace, next.site, result, { knownDead });
    const nowMs = deps.now();
    let rec = A.recordResult(prev, { ok: result.ok, reason: result.reason, action: result.action, nowMs, policy: A.policyAt(nowMs, s.runWindow, s.runMode) });
    rec = A.limitRetryToWindow(rec, nowMs, s.runWindow);
    s.items = { ...s.items, [next.key]: { ...rec, checkin: dates.checkin } };
    if (fromQueue) s.queue = s.queue.filter((q) => q.key !== next.key);
    if (result.ok) s.outbox = A.outboxAdd(s.outbox, result.saves, { key: next.key, runId: s.lastRunStart, nowMs });
    deps.log({ type: "page_done", item: next, result, rec, ms: nowMs - pageStart, sheet: (s.sheet || {})[next.key] || null });

    const blocked = A.BLOCK_REASONS.includes(result.reason);
    const ota = A.OTA_SITES.includes(next.site);
    const prevMode = s.runMode;
    if (blocked && ota) s.runMode = "safe";
    s.sitePace = Sched.afterPage(s.sitePace, next.site, nowMs, { blocked, reason: knownDead ? undefined : result.reason, policy: A.policyAt(nowMs, s.runWindow, s.runMode), startMs: pageStart });
    const lane = Sched.laneOf(next.site);
    s.otaBlocks = (s.otaBlocks || 0) + (blocked && ota ? 1 : 0);
    const blocks = ota ? s.otaBlocks : Sched.blocksOf(s.sitePace, next.site);
    s.siteCooldown = A.updateCooldowns(s.siteCooldown, next.site, result, nowMs, { key: lane, minutes: Sched.cooldownMinutes(blocks) });
    if (blocked) {
      const detail = `${result.reason} on ${next.key}${prevMode === "fast" && s.runMode === "safe" ? " · fast run switched to the safe pace" : ""}${result.evidence ? " · " + result.evidence : ""}`;
      if (blocks >= Sched.MAX_BLOCKS_PER_RUN || next.site === A.GOOGLE_SITE) {
        ({ queue: s.queue, items: s.items } = Sched.dropLane(s.queue, s.items, lane, "site_blocked"));
        logError(deps, s, `site stopped for this run (${lane}, block ${blocks})`, detail);
      } else {
        logError(deps, s, `site paused ${Sched.cooldownMinutes(blocks)} min (${lane}, block ${blocks})`, detail);
      }
      if (next.site === "goibibo") ({ queue: s.queue, items: s.items } = A.dropGoibibo(s.queue, s.items));
    }
    if (ota) s.lastOtaPageAt = pageStart;
  }

  // Every page is done: send the rows still waiting (backoff included), then close retries off.
  while (s.outbox.length) {
    const nowMs = deps.now();
    if (A.outboxNext(s.outbox, nowMs)) { await flushOutbox(deps, s, Infinity); continue; }
    const nextAt = Math.min(...s.outbox.map((e) => e.nextAt));
    await deps.sleep(Math.max(0, nextAt - nowMs));
  }
  s.items = A.expireRetries(s.items, deps.now(), null);
  s.lastRunEnd = deps.now();
  return s;
}

/** Counts for the end-of-run summary. */
function summary(A, s) {
  const out = { ...A.summarize(s.items), sold_out: 0, priced: 0, skipped: 0, byReason: {} };
  for (const v of Object.values(s.items)) {
    if (!v) continue;
    if (v.status === "ok" && v.reason === "sold_out") out.sold_out++;
    else if (v.status === "ok") out.priced++;
    if (v.status === "skipped") out.skipped++;
    if (v.status === "failed") out.byReason[v.reason] = (out.byReason[v.reason] || 0) + 1;
  }
  return out;
}

const hhmm = (ms) => { const d = new Date(ms + 330 * 60000); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };

module.exports = { prepareRun, drain, flushOutbox, stopRun, summary, datesFor, hhmm };
