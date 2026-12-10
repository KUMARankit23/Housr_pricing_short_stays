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
  // Pace: after a page on a site finishes, that site rests for a random gap before its next page.
  // ---------------------------------------------------------------------------
  // MakeMyTrip/Goibibo keep the same gap as before this scheduler (the run window's gapMinMs..
  // gapMaxMs); the difference is that the other sites work during that gap instead of waiting.
  // Housr's own booking engine needs only a short courtesy gap.
  S.HOUSR_GAP_MS = [3000, 5000];
  // Some sites need more rest than the window's gap. Goibibo started serving empty pages to the
  // collector (a soft block) after ~20 min at one page every ~30 s on 10 Dec 2026; at one page per
  // ~60 s (the effective rate of the loop before this scheduler) it never did. x2 restores that.
  S.SITE_GAP_FACTOR = { goibibo: 2 };
  // This many "listing removed" pages in a row on one site means the site is blocking us, not
  // that every hotel vanished (a real dead link is rare: 2 of 131 links on 10 Dec 2026).
  S.SOFT_BLOCK_STREAK = 3;
  // After a block (captcha / bare "200-OK" page) that site's gap is doubled for the rest of the
  // run (at most x4), on top of the 15-minute pause (AutoCore.SITE_COOLDOWN_MINUTES).
  S.SLOWDOWN_ON_BLOCK = 2;
  S.MAX_SLOWDOWN = 4;
  // Look at most this many queued items ahead of the oldest unfinished one, so a Housr property
  // and its comp set are still read within minutes of each other (prices comparable in time).
  S.LOOKAHEAD = 6;
  // Waits longer than this end the drain; the 1-minute alarm resumes the run (keeps the worker free).
  S.MAX_INLINE_WAIT_MS = 90000;

  const randIn = (min, max, rand) => min + Math.floor((rand == null ? Math.random() : rand) * (max - min + 1));

  /** Rest (ms) for `site` after one of its pages, given the run policy (AutoCore.policyAt) and the site's slowdown. */
  S.gapMs = (site, policy, pace, rand) => {
    if (site === "housr") return randIn(S.HOUSR_GAP_MS[0], S.HOUSR_GAP_MS[1], rand);
    const slowdown = (pace && pace[site] && pace[site].slowdown) || 1;
    const factor = S.SITE_GAP_FACTOR[site] || 1;
    return Math.round(randIn(policy.gapMinMs, policy.gapMaxMs, rand) * factor * slowdown);
  };

  /**
   * The page result as the run should treat it: the SOFT_BLOCK_STREAK-th "listing removed" page in
   * a row on a site becomes a soft_block (the site pauses like after a captcha).
   */
  S.classifyResult = (pace, site, result) => {
    if (!result || result.reason !== "listing_unavailable") return result;
    const streak = ((pace && pace[site] && pace[site].deadStreak) || 0) + 1;
    return streak >= S.SOFT_BLOCK_STREAK ? { ...result, reason: "soft_block" } : result;
  };

  /**
   * Pace state after a page on `site` finished at `endMs` with `reason` (classified): slowed down
   * if it was blocked, then not loadable again until its gap has passed. Also counts "listing
   * removed" pages in a row (see classifyResult). Returns a new object (inputs are not changed).
   */
  S.afterPage = (pace, site, endMs, { blocked = false, reason, policy, rand } = {}) => {
    const cur = (pace && pace[site]) || {};
    const slowdown = blocked ? Math.min(S.MAX_SLOWDOWN, (cur.slowdown || 1) * S.SLOWDOWN_ON_BLOCK) : (cur.slowdown || 1);
    const deadStreak = reason === "listing_unavailable" ? (cur.deadStreak || 0) + 1 : 0;
    const next = { ...(pace || {}), [site]: { ...cur, slowdown, deadStreak } };
    next[site].readyAt = endMs + S.gapMs(site, policy, next, rand);
    return next;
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
  S.planNext = ({ queue = [], retries = [], pace = {}, cooldowns = {}, nowMs, retriesAllowed = true }) => {
    const siteFree = (site) => Math.max((pace[site] && pace[site].readyAt) || 0, (cooldowns && cooldowns[site]) || 0);

    const backlog = {};
    for (const it of queue) backlog[it.site] = (backlog[it.site] || 0) + 1;

    const heap = new MinHeap(compareCandidates);
    const seenSite = new Set();
    // Items of a site paused after a block do not use up the look-ahead: the other sites carry on.
    let looked = 0;
    for (let i = 0; i < queue.length && looked < S.LOOKAHEAD; i++) {
      const it = queue[i];
      const paused = !!(cooldowns && cooldowns[it.site] > nowMs);
      if (!paused) looked++;
      if (seenSite.has(it.site)) continue;          // only the oldest queued item of each site
      seenSite.add(it.site);
      heap.push({ item: it, fromQueue: true, readyAt: siteFree(it.site), backlog: backlog[it.site], order: i });
    }
    if (retriesAllowed) {
      const firstRetry = {};
      for (const r of retries) if (!firstRetry[r.site] || r.retryAt < firstRetry[r.site].retryAt) firstRetry[r.site] = r;
      Object.values(firstRetry).forEach((r, n) => {
        heap.push({ item: r, fromQueue: false, readyAt: Math.max(siteFree(r.site), r.retryAt || 0), backlog: backlog[r.site] || 0, order: queue.length + n });
      });
    }

    const best = heap.pop();
    if (!best) return { next: null };
    if (best.readyAt <= nowMs) return { next: best.item, fromQueue: best.fromQueue };
    return { next: null, readyAt: best.readyAt };
  };

  /**
   * Estimated run length (ms) when nothing fails: the busiest site's lane (pages x (work + gap)),
   * or the total work if the lanes cannot overlap enough. workMs = time to load and read one page.
   */
  S.estimateMs = (items, policy, workMs) => {
    const per = {};
    for (const it of items || []) per[it.site] = (per[it.site] || 0) + 1;
    let lane = 0, total = 0;
    for (const [site, n] of Object.entries(per)) {
      const gap = site === "housr" ? (S.HOUSR_GAP_MS[0] + S.HOUSR_GAP_MS[1]) / 2 : ((policy.gapMinMs + policy.gapMaxMs) / 2) * (S.SITE_GAP_FACTOR[site] || 1);
      lane = Math.max(lane, n * (workMs + gap));
      total += n * workMs;
    }
    return Math.max(lane, total);
  };

  if (typeof module !== "undefined" && module.exports) module.exports = S;
  root.Scheduler = S;
})(typeof self !== "undefined" ? self : globalThis);
