// Run scheduler: decides which page to load next and when.
//
// Every site has its own pace: the time between two page loads ON THAT SITE (start to start).
// Pages of different sites fill each other's waiting time, so the run is as long as the busiest
// site's lane instead of the sum of every pause.
//
// Pure functions only (no Chrome APIs): loaded by background.js via importScripts and by the
// node tests via require().
(function (root) {
  "use strict";

  const S = {};

  // ---------------------------------------------------------------------------
  // Binary min-heap. O(log n) push/pop, O(1) peek.
  // ---------------------------------------------------------------------------
  class MinHeap {
    /** @param {(a, b) => number} compare negative when a must come out before b */
    constructor(compare) { this.compare = compare; this.items = []; }
    get size() { return this.items.length; }
    peek() { return this.items[0]; }
    push(value) {
      const a = this.items;
      a.push(value);
      let i = a.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (this.compare(a[i], a[parent]) >= 0) break;
        [a[i], a[parent]] = [a[parent], a[i]];
        i = parent;
      }
    }
    pop() {
      const a = this.items;
      if (!a.length) return undefined;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && this.compare(a[l], a[m]) < 0) m = l;
          if (r < a.length && this.compare(a[r], a[m]) < 0) m = r;
          if (m === i) break;
          [a[i], a[m]] = [a[m], a[i]];
          i = m;
        }
      }
      return top;
    }
  }
  S.MinHeap = MinHeap;

  // ---------------------------------------------------------------------------
  // Pace: after a page finishes, its LANE rests for a random gap before the lane's next page.
  // ---------------------------------------------------------------------------
  // MakeMyTrip and Goibibo belong to the same company and sit behind the same bot protection, so
  // they share ONE lane: the gap is between any two pages of either site. Live 10-11 Dec 2026, with
  // a lane per site, the two sites together loaded 23-33 pages in 10 minutes before every fresh
  // block; while Goibibo sat out its pause, MakeMyTrip kept loading pages and Goibibo was blocked
  // again on its first or second page back. It recovered only once MakeMyTrip had finished.
  // The run window's gapMinMs..gapMaxMs (AutoCore.RUN_POLICY) is the time between the STARTS of two
  // pages of the shared lane, so a run of fast pages is not packed tighter (MIN_REST_MS after the
  // previous page ended still applies). Housr's gap counts from the end of its page.
  S.MIN_REST_MS = 2000;
  S.LANE_OF = { makemytrip: "ota", goibibo: "ota" };
  // shared = false (a rested "fast" run, AutoCore.FAST_POLICY): every site in its own lane, as in the
  // morning run of 11 Dec 2026 (all 170 MakeMyTrip/Goibibo pages in 64 min, no block).
  S.laneOf = (site, shared = true) => (shared && S.LANE_OF[site]) || site;
  const sharedOf = (policy) => !policy || policy.shared !== false;
  // Housr's own booking engine (its own lane) needs only a short courtesy gap.
  S.HOUSR_GAP_MS = [3000, 5000];
  // This many "listing removed" pages in a row on one site means the site is blocking us, not
  // that every hotel vanished (a real dead link is rare: 2 of 131 links on 10 Dec 2026).
  S.SOFT_BLOCK_STREAK = 3;
  // After a block the lane's gap grows x1.5 (at most x3) and shrinks back one step after every
  // RECOVER_AFTER pages in a row without a block (the old x2-per-block, x4 cap never recovered:
  // on 11 Dec Goibibo crawled at one page per 2-3 min for the rest of the run).
  S.SLOWDOWN_ON_BLOCK = 1.5;
  S.MAX_SLOWDOWN = 3;
  S.RECOVER_AFTER = 10;
  // A block pauses the whole lane, longer each time: 15 min was too short (11 Dec: the first page
  // after each 15-min pause was fine, the next one was blocked again). The third block in a run
  // ends the lane for that run: its remaining pages are skipped (see dropLane), because poking a
  // site that keeps blocking only makes the block last longer.
  S.COOLDOWN_MINUTES = [30, 45];
  S.MAX_BLOCKS_PER_RUN = 3;
  /** Pause (minutes) after the lane's `blocks`-th block of the run. */
  S.cooldownMinutes = (blocks) => S.COOLDOWN_MINUTES[Math.min(Math.max(blocks, 1), S.COOLDOWN_MINUTES.length) - 1];
  // Look at most this many queued items ahead of the oldest unfinished one, so a Housr property
  // and its comp set are still read within minutes of each other (prices comparable in time).
  S.LOOKAHEAD = 6;
  // Waits longer than this end the drain; the 1-minute alarm resumes the run (keeps the worker free).
  S.MAX_INLINE_WAIT_MS = 90000;

  const randIn = (min, max, rand) => min + Math.floor((rand == null ? Math.random() : rand) * (max - min + 1));

  /** Rest (ms) for the lane of `site` after one of its pages, given the run policy (AutoCore.policyAt) and the lane's slowdown. */
  S.gapMs = (site, policy, pace, rand) => {
    if (site === "housr") return randIn(S.HOUSR_GAP_MS[0], S.HOUSR_GAP_MS[1], rand);
    const lane = pace && pace[S.laneOf(site, sharedOf(policy))];
    const slowdown = (lane && lane.slowdown) || 1;
    const factor = (policy && policy.siteFactor && policy.siteFactor[site]) || 1;
    return Math.round(randIn(policy.gapMinMs, policy.gapMaxMs, rand) * factor * slowdown);
  };

  /**
   * The page result as the run should treat it: the SOFT_BLOCK_STREAK-th "listing removed" page in
   * a row on a site becomes a soft_block (the lane pauses like after a captcha). A link that was
   * already "listing removed" earlier in this run (knownDead) is a dead link, not a block.
   */
  S.classifyResult = (pace, site, result, { knownDead = false } = {}) => {
    if (!result || result.reason !== "listing_unavailable" || knownDead) return result;
    const streak = ((pace && pace[site] && pace[site].deadStreak) || 0) + 1;
    return streak >= S.SOFT_BLOCK_STREAK ? { ...result, reason: "soft_block" } : result;
  };

  /**
   * Pace state after a page on `site` (started at `startMs`) finished at `endMs` with `reason` (classified): its lane is
   * slowed down and counts a block if it was blocked, recovers after RECOVER_AFTER clean pages,
   * and may not load again until its gap has passed. Also counts "listing removed" pages in a row
   * per site (see classifyResult). Returns a new object (inputs are not changed).
   * pace = { [lane]: { readyAt, slowdown, clean, blocks }, [site]: { deadStreak } } (Housr: lane = site).
   */
  S.afterPage = (pace, site, endMs, { blocked = false, reason, policy, rand, startMs } = {}) => {
    const shared = sharedOf(policy);
    const lane = S.laneOf(site, shared);
    const cur = (pace && pace[lane]) || {};
    let slowdown = cur.slowdown || 1, clean = cur.clean || 0, blocks = cur.blocks || 0;
    if (blocked) { slowdown = Math.min(S.MAX_SLOWDOWN, slowdown * S.SLOWDOWN_ON_BLOCK); clean = 0; blocks += 1; }
    else if (slowdown > 1) {
      clean += 1;
      if (clean >= S.RECOVER_AFTER) { slowdown = Math.max(1, slowdown / S.SLOWDOWN_ON_BLOCK); clean = 0; }
    } else clean = 0;
    const next = { ...(pace || {}) };
    next[lane] = { ...cur, slowdown, clean, blocks };
    const siteCur = next[site] || {};
    next[site] = { ...siteCur, deadStreak: reason === "listing_unavailable" ? (siteCur.deadStreak || 0) + 1 : 0 };
    const from = site === "housr" || startMs == null || !shared ? endMs : startMs;
    next[lane] = { ...next[lane], readyAt: Math.max(endMs + S.MIN_REST_MS, from + S.gapMs(site, policy, next, rand)) };
    return next;
  };

  /** Blocks the lane of `site` has had in this run. */
  S.blocksOf = (pace, site) => ((pace && pace[S.laneOf(site)] && pace[S.laneOf(site)].blocks) || 0);

  /**
   * Give up on a lane for the rest of the run (after MAX_BLOCKS_PER_RUN blocks): its queued pages
   * and retries become failures with `reason`. Returns { queue, items } (new objects).
   */
  S.dropLane = (queue, items, lane, reason) => {
    const inLane = (site) => S.laneOf(site) === lane;
    const nextItems = { ...(items || {}) };
    for (const [k, v] of Object.entries(nextItems)) {
      if (v && inLane(v.site) && (v.status === "pending" || v.status === "retry")) nextItems[k] = { ...v, status: "failed", reason, retryAt: null };
    }
    return { queue: (queue || []).filter((it) => !inLane(it.site)), items: nextItems };
  };

  // ---------------------------------------------------------------------------
  // Picking the next page
  // ---------------------------------------------------------------------------
  // Candidates (at most one queued item and one retry per site) go into a min-heap ordered by:
  //   1. readyAt  – the earliest moment the page may load (site pace, site cooldown, retry time)
  //   2. queued items before retries (a run's first pass comes first)
  //   3. the site with the bigger backlog (the lane that decides how long the run takes)
  //   4. queue order
  // Complexity: O(n) to scan the queue + O(k log k) for k ≤ 2 × sites candidates.
  const compareCandidates = (a, b) =>
    a.readyAt - b.readyAt ||
    (a.fromQueue === b.fromQueue ? 0 : a.fromQueue ? -1 : 1) ||
    b.backlog - a.backlog ||
    a.order - b.order;

  /**
   * @param {object} p
   * @param {Array}  p.queue          items still to load in this run, in run order
   * @param {Array}  p.retries        retry items ({..., retryAt}) of this run
   * @param {object} p.pace           { [site]: { readyAt, slowdown } }
   * @param {object} p.cooldowns      { [site]: untilMs } (site paused after a block)
   * @param {number} p.nowMs
   * @param {boolean} p.retriesAllowed false outside the run window (closed or stopped)
   * @returns {{ next: object|null, fromQueue?: boolean, readyAt?: number }}
   *          next = item to load now; otherwise readyAt = when something becomes loadable (or undefined).
   */
  S.planNext = ({ queue = [], retries = [], pace = {}, cooldowns = {}, nowMs, retriesAllowed = true, shared = true }) => {
    // A lane is paused by cooldowns[lane] (cooldowns[site] is still honoured: state saved before lanes).
    const laneOf = (site) => S.laneOf(site, shared);
    // A pause is always kept for MakeMyTrip + Goibibo together (their shared lane), whatever the mode.
    const pausedUntil = (site) => Math.max((cooldowns && cooldowns[S.laneOf(site)]) || 0, (cooldowns && cooldowns[site]) || 0);
    const siteFree = (site) => Math.max((pace[laneOf(site)] && pace[laneOf(site)].readyAt) || 0, pausedUntil(site));

    // Backlog per lane: MakeMyTrip and Goibibo then simply follow the queue order.
    const backlog = {};
    for (const it of queue) backlog[laneOf(it.site)] = (backlog[laneOf(it.site)] || 0) + 1;

    const heap = new MinHeap(compareCandidates);
    const seenSite = new Set();
    // Items of a site paused after a block do not use up the look-ahead: the other sites carry on.
    let looked = 0;
    for (let i = 0; i < queue.length && looked < S.LOOKAHEAD; i++) {
      const it = queue[i];
      const paused = pausedUntil(it.site) > nowMs;
      if (!paused) looked++;
      if (seenSite.has(it.site)) continue;          // only the oldest queued item of each site
      seenSite.add(it.site);
      heap.push({ item: it, fromQueue: true, readyAt: siteFree(it.site), backlog: backlog[laneOf(it.site)], order: i });
    }
    if (retriesAllowed) {
      const firstRetry = {};
      for (const r of retries) if (!firstRetry[r.site] || r.retryAt < firstRetry[r.site].retryAt) firstRetry[r.site] = r;
      Object.values(firstRetry).forEach((r, n) => {
        heap.push({ item: r, fromQueue: false, readyAt: Math.max(siteFree(r.site), r.retryAt || 0), backlog: backlog[laneOf(r.site)] || 0, order: queue.length + n });
      });
    }

    const best = heap.pop();
    if (!best) return { next: null };
    if (best.readyAt <= nowMs) return { next: best.item, fromQueue: best.fromQueue };
    return { next: null, readyAt: best.readyAt };
  };

  /**
   * Estimated run length (ms) when nothing fails: the busiest lane (pages x (work + gap)), or the
   * total work if the lanes cannot overlap enough. workMs = time to load and read one page.
   */
  S.estimateMs = (items, policy, workMs) => {
    const per = {};
    const shared = sharedOf(policy);
    for (const it of items || []) per[S.laneOf(it.site, shared)] = (per[S.laneOf(it.site, shared)] || 0) + 1;
    let lane = 0, total = 0;
    for (const [name, n] of Object.entries(per)) {
      // Housr rests after its page. Shared lane: pages START a gap apart (a slow page: work + MIN_REST_MS).
      // Own lanes (fast run): each site rests its gap (x its factor) after its page.
      const avg = (policy.gapMinMs + policy.gapMaxMs) / 2;
      const per = name === "housr" ? workMs + (S.HOUSR_GAP_MS[0] + S.HOUSR_GAP_MS[1]) / 2
        : shared ? Math.max(avg, workMs + S.MIN_REST_MS)
        : workMs + avg * ((policy.siteFactor && policy.siteFactor[name]) || 1);
      lane = Math.max(lane, n * per);
      total += n * workMs;
    }
    return Math.max(lane, total);
  };

  if (typeof module !== "undefined" && module.exports) module.exports = S;
  root.Scheduler = S;
})(typeof self !== "undefined" ? self : globalThis);
