// Pure logic for scheduled ("automatic") price collection.
// Loaded by background.js via importScripts (sets self.AutoCore) and by Node tests via require().
// No chrome.* calls in here: everything that touches the browser is injected.
(function (root) {
  const A = {};

  // ---------------------------------------------------------------------------
  // Schedule constants
  // ---------------------------------------------------------------------------
  A.FULL_RUN_MINUTES = 180;          // (legacy) length of one collection window
  // Daily collection windows in India time (minutes after midnight IST).
  // One full run starts at each window's start; its retries must finish inside the window.
  A.RUN_WINDOWS = [
    { start: 10 * 60, end: 13 * 60, label: "10 AM – 1 PM",
      retryDelayMinutes: 20, maxRetries: 2, gapMinMs: 20000, gapMaxMs: 40000 },
    // 1 PM is the priority run: faster pace and more persistent retries until 4 PM.
    { start: 13 * 60, end: 16 * 60, label: "1 PM – 4 PM", priority: true,
      retryDelayMinutes: 10, maxRetries: 6, gapMinMs: 12000, gapMaxMs: 25000 }
  ];
  // If Chrome was closed at a window's start, still run later in that window,
  // but only if at least this much of the window is left.
  A.MIN_MINUTES_LEFT_TO_START = 45;
  A.RETRY_DELAY_MINUTES = 20;        // failed item retried 20 min later
  A.MAX_RETRIES = 2;                 // at most 2 retries per item per full run
  A.GAP_MIN_MS = 20000;              // randomized gap between page loads
  A.GAP_MAX_MS = 40000;
  A.LOAD_TIMEOUT_MS = 60000;         // tab must reach status "complete" within this
  A.SETTLE_MS = 4000;                // minimum wait after load for client-rendered prices
  A.PRICE_WAIT_MS = 25000;           // keep checking up to this long for a price to appear
  A.REVIEW_WAIT_MS = 30000;          // max wait for the review page after clicking the room
  A.PRICE_READY_RX = /total for stay|total amount to be paid|taxes\s*&\s*fees[\s\S]{0,70}?(?:BOOK THIS NOW|BOOK NOW|SELECT ROOM|VIEW \d+ ROOM OPTIONS?)|not available for (?:the )?selected dates|you just missed it|this property is sold out|no rooms available/i;
  A.LOCK_STALE_MS = 3 * 60000;       // a run whose heartbeat is older than this is considered dead
  A.SITES = ["housr", "makemytrip", "goibibo"];

  // ---------------------------------------------------------------------------
  // Per-site check-in / check-out URL formats.
  //   makemytrip: CONFIRMED 2026-12-08 in a real browser: hotel-details page with
  //               checkin=12202026&checkout=12212026 (MMDDYYYY) showed "20 Dec 2026 / 21 Dec 2026".
  //   goibibo:    CONFIRMED 2026-12-08: the hotel page rewrites unknown formats to its own
  //               canonical ?checkin=YYYYMMDD&checkout=YYYYMMDD&roomString=1-2-0 and keeps
  //               YYYYMMDD values we pass in.
  //   housr:      >>> NOT CONFIRMED <<< The eZee/ipms247 booking engine's deep-link parameter
  //               names could not be verified (housrstays.com exposes no booking-engine link).
  //               ADJUST HOUSR_DATE_FORMAT below once you see the URL the booking engine uses
  //               after you pick dates manually. parse.js accepts ISO dates for checkin/checkout.
  // ---------------------------------------------------------------------------
  // CONFIRMED 2026-12-08: https://letsbook.me/booking/housrqcity/billing/?checkin=2026-12-08&checkout=2026-12-09&adults=1&children=0
  A.HOUSR_DATE_FORMAT = { checkin: "checkin", checkout: "checkout", format: "YYYY-MM-DD", confirmed: true,
                          defaults: { adults: "1", children: "0" } };

  A.SITE_DATE_FORMATS = {
    makemytrip: { checkin: "checkin", checkout: "checkout", format: "MMDDYYYY", confirmed: true },
    goibibo:    { checkin: "checkin", checkout: "checkout", format: "YYYYMMDD", confirmed: true,
                  defaults: { roomString: "1-2-0" } },
    housr:      A.HOUSR_DATE_FORMAT
  };

  // If true, an item only counts as saved when the page URL after loading still carries the
  // scheduled check-in date (parsed by Parse.parseDates). Protects against a site silently
  // dropping our dates and showing a price for some other night.
  A.REQUIRE_DATES_IN_FINAL_URL = true;

  // ---------------------------------------------------------------------------
  // Dates (IST, one night: today -> tomorrow)
  // ---------------------------------------------------------------------------
  const IST_OFFSET_MS = 330 * 60000;
  const pad = (n) => String(n).padStart(2, "0");
  const isoFromUTCDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

  A.istStayDates = (nowMs) => {
    const ist = new Date((nowMs == null ? Date.now() : nowMs) + IST_OFFSET_MS);
    const ci = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
    const co = new Date(ci.getTime() + 86400000);
    return { checkin: isoFromUTCDate(ci), checkout: isoFromUTCDate(co) };
  };

  // ---------------------------------------------------------------------------
  // Collection windows (IST)
  // ---------------------------------------------------------------------------
  const istMidnightMs = (nowMs) => {
    const ist = nowMs + IST_OFFSET_MS;
    return ist - (((ist % 86400000) + 86400000) % 86400000) - IST_OFFSET_MS;
  };

  /** The window containing nowMs: { index, startMs, endMs, slot } or null. */
  A.windowAt = (nowMs) => {
    const midnight = istMidnightMs(nowMs);
    const day = A.istStayDates(nowMs).checkin;
    for (let i = 0; i < A.RUN_WINDOWS.length; i++) {
      const w = A.RUN_WINDOWS[i];
      const startMs = midnight + w.start * 60000;
      const endMs = midnight + w.end * 60000;
      if (nowMs >= startMs && nowMs < endMs) return { index: i, startMs, endMs, slot: `${day}#${i}`, label: w.label };
    }
    return null;
  };

  /** Start time (ms) of the next window that begins strictly after nowMs. */
  A.nextWindowStart = (nowMs) => {
    for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
      const midnight = istMidnightMs(nowMs) + dayOffset * 86400000;
      for (const w of A.RUN_WINDOWS) {
        const startMs = midnight + w.start * 60000;
        if (startMs > nowMs) return startMs;
      }
    }
    return null;
  };

  /**
   * Should a scheduled full run start now? Yes when we are inside a window whose run
   * has not happened yet (lastRunSlot differs) and enough of the window is left.
   */
  A.shouldStartScheduledRun = (nowMs, lastRunSlot) => {
    const w = A.windowAt(nowMs);
    if (!w || w.slot === lastRunSlot) return null;
    if (w.endMs - nowMs < A.MIN_MINUTES_LEFT_TO_START * 60000) return null;
    return w;
  };

  /** A retry is only allowed if it is still inside the window the attempt happened in. */
  A.limitRetryToWindow = (rec, nowMs) => {
    if (!rec || rec.status !== "retry") return rec;
    const w = A.windowAt(nowMs);
    if (w && rec.retryAt != null && rec.retryAt < w.endMs) return rec;
    return { ...rec, status: "failed", retryAt: null, reason: rec.reason ? `${rec.reason} (window closed)` : "window_closed" };
  };

  A.formatDate = (iso, format) => {
    const [y, m, d] = iso.split("-");
    switch (format) {
      case "MMDDYYYY": return m + d + y;
      case "YYYYMMDD": return y + m + d;
      case "DD-MM-YYYY": return `${d}-${m}-${y}`;
      case "DD/MM/YYYY": return `${d}/${m}/${y}`;
      case "YYYY-MM-DD": return iso;
      default: throw new Error("unknown date format " + format);
    }
  };

  A.buildSiteUrl = (baseUrl, site, dates) => {
    const fmt = A.SITE_DATE_FORMATS[site];
    if (!fmt) throw new Error("unknown site " + site);
    const u = new URL(String(baseUrl).trim());
    // Remove any stale date params in other spellings so the page cannot pick them up.
    ["checkin", "checkIn", "check_in", "arrival", "checkout", "checkOut", "check_out", "departure"]
      .forEach((k) => u.searchParams.delete(k));
    u.searchParams.set(fmt.checkin, A.formatDate(dates.checkin, fmt.format));
    u.searchParams.set(fmt.checkout, A.formatDate(dates.checkout, fmt.format));
    if (fmt.defaults) for (const [k, v] of Object.entries(fmt.defaults)) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return u.toString();
  };

  // Compare the URL the tab ended on with the scheduled dates.
  // Returns null when OK, otherwise a failure reason.
  A.verifyFinalUrlDates = (finalUrl, dates, parseDates) => {
    if (!A.REQUIRE_DATES_IN_FINAL_URL) return null;
    const got = parseDates(finalUrl || "") || {};
    if (!got.checkin) return "dates_unverified";
    if (got.checkin !== dates.checkin) return "date_mismatch";
    if (got.checkout && got.checkout !== dates.checkout) return "date_mismatch";
    return null;
  };

  // ---------------------------------------------------------------------------
  // Captcha / bot-protection / error-page detection (we never try to get past these)
  // ---------------------------------------------------------------------------
  const CAPTCHA_RX = /captcha|verify (?:that )?you(?:'| a)re (?:a )?human|are you a robot|i'?m not a robot|press (?:&|and) hold|unusual traffic|security check to continue|checking your browser|human verification/i;
  const BLOCKED_RX = /access denied|request blocked|you have been blocked|you don'?t have permission to access|403 forbidden|\bforbidden\b|too many requests|rate limit(?:ed)?|bot (?:detected|activity)|service unavailable|502 bad gateway|504 gateway|err_|this site can.t be reached/i;

  A.detectBlock = (title, text) => {
    const head = `${title || ""}\n${String(text || "").slice(0, 2000)}`;
    if (CAPTCHA_RX.test(head)) return "captcha";
    if (BLOCKED_RX.test(head)) return "blocked";
    if (String(text || "").trim().length < 200) return "empty_page";
    return null;
  };

  // Same sold-out test the popup uses.
  A.SOLD_OUT_RX = /sold\s*out|not\s*available|no\s*rooms|unavailable|out of stock/i;

  // ---------------------------------------------------------------------------
  // Payload (same shape as the popup's Save button)
  // ---------------------------------------------------------------------------
  // frame: { title, h1, text, url }  ;  item: { property, city, site }
  // Returns { ok: true, payload } or { ok: false, reason }.
  A.buildCapture = ({ token, item, dates, frame, Parse }) => {
    const text = (frame && frame.text) || "";
    const block = A.detectBlock(frame && frame.title, text);
    if (block) return { ok: false, reason: block };

    // Not bookable tonight (the site then advertises OTHER dates' prices): record as sold out,
    // never as a price.
    const notAvailable = Parse.isNotAvailable(text, item.site);
    let d;
    if (notAvailable) d = {};
    else if (A.REVIEW_SITES.includes(item.site)) {
      // The payable amount (coupon applied) only appears on the booking review page.
      const review = frame && frame.review && Parse.extractReview(frame.review.text, item.site);
      if (!review) return { ok: false, reason: (frame && frame.review && frame.review.reason) || "review_not_reached" };
      d = review;
    } else d = Parse.extract(text, item.site);
    if (item.site !== "housr" && !notAvailable && !d.from_offer && !d.from_review && d.final != null && !/Total Amount to be paid|Amount Payable/i.test(text)) {
      // A number found by the loose review-page patterns on a hotel page is not trustworthy.
      return { ok: false, reason: "no_price" };
    }
    const soldOut = notAvailable || (d.final == null && A.SOLD_OUT_RX.test(text));
    if (d.final == null && !soldOut) return { ok: false, reason: "no_price" };

    const r = {
      site: item.site,
      property: item.property,
      checkin: dates.checkin,
      checkout: dates.checkout,
      plan: "",
      coupon_name: d.coupon_name || "",
      listed: d.listed ?? null,
      property_discount: d.property_discount ?? null,
      after_discount: d.after_discount ?? null,
      taxes: d.taxes ?? null,
      coupon_amount: d.coupon_amount ?? null,
      final: d.final ?? null,
      sold_out: soldOut ? "YES" : "NO"
    };
    const flags = Parse.audit(r);
    const payload = {
      token,
      ...r,
      city: item.city || "",
      computed_total: r.computed_total ?? null,
      mismatch: flags.length && r.sold_out === "NO" ? "YES" : (r.computed_total == null ? "" : "NO"),
      logged_in: /login or create account/i.test(text) ? "no" : "yes/unknown"
    };
    const reviews = item.site === "housr" ? null : Parse.extractReviews(text, item.site);
    return { ok: true, payload, reviews: reviews ? A.buildReviewPayload(token, item, reviews, Parse) : null };
  };

  /** Stable 32-bit FNV-1a hex fingerprint: the same review seen on many runs gets the same id. */
  A.fingerprint = (str) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, "0");
  };

  A.reviewWithId = (site, property, r, Parse) => {
    const stay = Parse && Parse.stayDateOf ? Parse.stayDateOf(r.when) : { date: "", precision: "" };
    const key = [site, property, r.author, r.rating, r.when, r.title, String(r.text || "").slice(0, 200)].join("|").toLowerCase();
    return { id: `${site.slice(0, 2)}-${A.fingerprint(key)}`, ...r, stay_date: stay.date, stay_precision: stay.precision };
  };

  /** Review snapshot for the Apps Script "saveReviews" action (one row per property + site). */
  A.buildReviewPayload = (token, item, r, Parse) => ({
    token,
    action: "saveReviews",
    property: item.property,
    city: item.city || "",
    site: item.site,
    rating: r.rating,
    scale: r.scale || 5,
    label: r.label || "",
    ratings_count: r.ratings_count,
    reviews_count: r.reviews_count,
    reviews_json: JSON.stringify((r.reviews || []).slice(0, 10).map((x) => A.reviewWithId(item.site, item.property, x, Parse)))
  });

  // ---------------------------------------------------------------------------
  // Properties -> work items
  // ---------------------------------------------------------------------------
  A.itemKey = (property, site) => `${property}|${site}`;

  A.buildItems = (properties) => {
    const items = [];
    for (const p of properties || []) {
      if (!p || !p.is_active || !p.property_name) continue;
      for (const site of A.SITES) {
        const url = String(p[site + "_url"] || "").trim();
        if (!url) continue;
        try { new URL(url); } catch (e) { continue; }
        items.push({ key: A.itemKey(p.property_name, site), property: p.property_name, city: p.city || "", site, url });
      }
    }
    return items;
  };

  // ---------------------------------------------------------------------------
  // Retry decisions
  // ---------------------------------------------------------------------------
  // prev: item state before this attempt ({attempts}) ; returns the new item state.
  A.recordResult = (prev, { ok, reason, nowMs, action, policy }) => {
    const attempts = ((prev && prev.attempts) || 0) + 1;
    const base = { property: prev.property, city: prev.city, site: prev.site, url: prev.url, attempts, at: nowMs };
    if (ok) return { ...base, status: "ok", reason: action || "saved", retryAt: null };
    if (A.NO_RETRY_REASONS.includes(reason)) return { ...base, status: "failed", reason, retryAt: null };
    const retriesUsed = attempts - 1;
    const maxRetries = policy && policy.maxRetries != null ? policy.maxRetries : A.MAX_RETRIES;
    const delayMinutes = policy && policy.retryDelayMinutes != null ? policy.retryDelayMinutes : A.RETRY_DELAY_MINUTES;
    if (retriesUsed < maxRetries) {
      return { ...base, status: "retry", reason, retryAt: nowMs + delayMinutes * 60000 };
    }
    return { ...base, status: "failed", reason, retryAt: null };
  };

  A.dueRetries = (items, nowMs) =>
    Object.entries(items || {})
      .filter(([, s]) => s && s.status === "retry" && s.retryAt != null && s.retryAt <= nowMs)
      .sort((a, b) => a[1].retryAt - b[1].retryAt)
      .map(([key, s]) => ({ key, property: s.property, city: s.city, site: s.site, url: s.url }));

  A.nextRetryAt = (items) => {
    let best = null;
    for (const s of Object.values(items || {})) if (s && s.status === "retry" && s.retryAt != null && (best == null || s.retryAt < best)) best = s.retryAt;
    return best;
  };

  A.fullRunDue = (lastRunStartMs, nowMs) =>
    !lastRunStartMs || nowMs - lastRunStartMs >= A.FULL_RUN_MINUTES * 60000;

  A.lockIsStale = (lock, nowMs) => !lock || !lock.heartbeat || nowMs - lock.heartbeat > A.LOCK_STALE_MS;

  A.randomGapMs = (rand, policy) => {
    const min = policy && policy.gapMinMs != null ? policy.gapMinMs : A.GAP_MIN_MS;
    const max = policy && policy.gapMaxMs != null ? policy.gapMaxMs : A.GAP_MAX_MS;
    return min + Math.floor((rand == null ? Math.random() : rand) * (max - min + 1));
  };

  /** Retry/pace settings for the window containing nowMs (defaults outside windows). */
  A.policyAt = (nowMs) => {
    const w = A.windowAt(nowMs);
    return w ? A.RUN_WINDOWS[w.index] : { retryDelayMinutes: A.RETRY_DELAY_MINUTES, maxRetries: A.MAX_RETRIES, gapMinMs: A.GAP_MIN_MS, gapMaxMs: A.GAP_MAX_MS };
  };

  A.summarize = (items) => {
    const out = { saved: 0, failed: 0, retry: 0 };
    for (const s of Object.values(items || {})) {
      if (!s) continue;
      if (s.status === "ok") out.saved++;
      else if (s.status === "failed") out.failed++;
      else if (s.status === "retry") out.retry++;
    }
    return out;
  };

  // ---------------------------------------------------------------------------
  // One item, end to end, with injected browser + network.
  // deps: { openAndExtract(url) -> {title,h1,text,url} (throws Error with .reason on timeout etc.),
  //         fetch, Parse, token, postUrl, dates }
  // Returns { ok, reason, action }.
  // ---------------------------------------------------------------------------
  /** Sites whose price is read from the booking review page (after clicking the cheapest room).
   *  Empty since 9 Dec 2026: Goibibo is read from the hotel page like MakeMyTrip:
   *  the cheapest room option, taxes included, no checkout coupon. */
  A.REVIEW_SITES = [];

  /** Failures that retrying cannot fix. */
  A.NO_RETRY_REASONS = ["needs_booking_link", "bad_url", "settings_missing"];

  /** housrstays.com pages are brochures without prices; Housr prices need the letsbook.me booking link. */
  A.needsBookingLink = (item) => {
    if (item.site !== "housr") return false;
    try { return /(^|\.)housrstays\.com$/i.test(new URL(item.url).hostname); } catch (e) { return false; }
  };

  A.processItem = async (item, deps) => {
    const { Parse, dates } = deps;
    if (A.needsBookingLink(item)) return { ok: false, reason: "needs_booking_link" };
    let pageUrl;
    try { pageUrl = A.buildSiteUrl(item.url, item.site, dates); }
    catch (e) { return { ok: false, reason: "bad_url" }; }

    let frame;
    try { frame = await deps.openAndExtract(pageUrl, item.site); }
    catch (e) { return { ok: false, reason: (e && e.reason) || "timeout" }; }

    const cap = A.buildCapture({ token: deps.token, item, dates, frame, Parse });
    if (!cap.ok) return cap;

    // When the price came from the review page, the dates that matter are the review page's.
    const checkedUrl = (frame.review && frame.review.url) || frame.url || pageUrl;
    const dateProblem = A.verifyFinalUrlDates(checkedUrl, dates, Parse.parseDates);
    if (dateProblem) return { ok: false, reason: dateProblem };

    const saved = await A.postCapture(deps.fetch, deps.postUrl, cap.payload);
    // Reviews are best-effort: they never change the price result.
    if (saved.ok && cap.reviews) {
      try { await A.postCapture(deps.fetch, deps.postUrl, cap.reviews, { attempts: 1 }); } catch (e) { /* ignore */ }
    }
    return saved;
  };

  // ---------------------------------------------------------------------------
  // Network helpers: every request has a time limit, transient failures are retried.
  // ---------------------------------------------------------------------------
  A.NET_TIMEOUT_MS = 30000;
  A.NET_RETRIES = 3;                 // attempts per request (1 + 2 retries)
  A.NET_BACKOFF_MS = [0, 3000, 8000];

  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  /** fetch with a hard time limit; never hangs. */
  A.fetchWithTimeout = async (fetchFn, url, init = {}, timeoutMs = A.NET_TIMEOUT_MS) => {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => { try { ctrl && ctrl.abort(); } catch (e) {} reject(Object.assign(new Error("request timed out"), { transient: true })); }, timeoutMs);
    });
    try {
      return await Promise.race([fetchFn(url, ctrl ? { ...init, signal: ctrl.signal } : init), timeout]);
    } finally {
      clearTimeout(timer);
    }
  };

  /** Run fn up to `attempts` times; retry only when it throws an error marked transient. */
  A.withRetries = async (fn, { attempts = A.NET_RETRIES, backoff = A.NET_BACKOFF_MS, sleep = delay } = {}) => {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await sleep(backoff[Math.min(i, backoff.length - 1)] || 0);
      try { return await fn(i); }
      catch (e) { lastErr = e; if (!e || !e.transient) throw e; }
    }
    throw lastErr;
  };

  const transient = (msg) => Object.assign(new Error(msg), { transient: true });

  A.postCapture = async (fetchFn, postUrl, payload, opts = {}) => {
    try {
      return await A.withRetries(async () => {
        let res;
        try {
          res = await A.fetchWithTimeout(fetchFn, postUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            redirect: "follow"
          }, opts.timeoutMs);
        } catch (e) { throw transient("network: " + (e && e.message)); }
        if (res.status >= 500 || res.status === 429) throw transient("HTTP " + res.status);
        if (!res.ok) return { ok: false, reason: "save_failed" };
        let out;
        try { out = JSON.parse(await res.text()); } catch (e) { throw transient("bad JSON from sheet"); }
        if (!out || !out.ok) return { ok: false, reason: "save_failed" };
        return { ok: true, action: payload.sold_out === "YES" ? "sold_out" : (out.action || "saved") };
      }, opts);
    } catch (e) {
      return { ok: false, reason: "save_failed" };
    }
  };

  A.fetchProperties = async (fetchFn, url, token, opts = {}) => {
    const u = new URL(url);
    u.searchParams.set("action", "properties");
    u.searchParams.set("token", token);
    return A.withRetries(async () => {
      let res;
      try { res = await A.fetchWithTimeout(fetchFn, u.toString(), { redirect: "follow" }, opts.timeoutMs); }
      catch (e) { throw transient("properties network: " + (e && e.message)); }
      if (res.status >= 500 || res.status === 429) throw transient("properties HTTP " + res.status);
      if (!res.ok) throw new Error("properties HTTP " + res.status);
      let out;
      try { out = JSON.parse(await res.text()); } catch (e) { throw transient("properties: bad JSON"); }
      if (!out || !out.ok || !Array.isArray(out.data)) throw new Error("properties: " + ((out && out.error) || "bad response"));
      return out.data;
    }, opts);
  };

  // ---------------------------------------------------------------------------
  // Error log: last N problems, kept small, for the popup and for diagnosis.
  // ---------------------------------------------------------------------------
  A.ERROR_LOG_SIZE = 30;
  A.appendError = (log, where, err, nowMs) => {
    const entry = { at: nowMs, where: String(where).slice(0, 40), message: String((err && err.message) || err || "unknown").slice(0, 200) };
    return [...(Array.isArray(log) ? log : []), entry].slice(-A.ERROR_LOG_SIZE);
  };

  /** If a scheduled run could not start (e.g. sheet unreachable), try again this soon. */
  A.RUN_START_RETRY_MINUTES = 5;

  if (typeof module !== "undefined" && module.exports) module.exports = A; else root.AutoCore = A;
})(typeof self !== "undefined" ? self : this);
