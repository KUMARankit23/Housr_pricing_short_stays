// Pure logic for price collection runs. A run starts ONLY when the user presses "Run now" in the
// popup: there is no schedule. A run's retries belong to its run window (RUN_WINDOW_MINUTES from
// the moment Run now was pressed); the window is stored in state and passed in explicitly.
// Loaded by background.js via importScripts (sets self.AutoCore) and by Node tests via require().
// No chrome.* calls in here: everything that touches the browser is injected.
(function (root) {
  const A = {};

  // ---------------------------------------------------------------------------
  // Run constants
  // ---------------------------------------------------------------------------
  // Retries of a run may happen up to this long after Run now was pressed. 4 h: the first pass
  // takes about 2 h 20 min at the pace below and a lane may be paused 30 + 45 min after blocks.
  A.RUN_WINDOW_MINUTES = 240;
  // Retry and pace settings while a run window is open: retry every 10 min (max 6). MakeMyTrip and
  // Goibibo share one lane (scheduler.js) and its pages START 40-60 s apart, however fast they load:
  // at most 15 and on average 12 pages per 10 minutes for both sites TOGETHER. Live 10-11 Dec 2026
  // every fresh block came after 23-33 pages in 10 min (MakeMyTrip 12-25 s after its own pages plus
  // Goibibo 24-50 s after its own, each site in its own lane).
  A.RUN_POLICY = Object.freeze({ retryDelayMinutes: 10, maxRetries: 6, gapMinMs: 40000, gapMaxMs: 60000, shared: true });
  // A RESTED run (no MakeMyTrip/Goibibo page for REST_HOURS) uses the pace of the morning run of
  // 11 Dec 2026, which loaded all 170 MakeMyTrip/Goibibo pages in 64 min without a single block:
  // each site in its own lane, MakeMyTrip 12-25 s after its own page, Goibibo twice that. The same
  // pace was blocked within 11 min when started only ~2 h after that run: the sites count our
  // pages over a few hours. A fast run that is blocked anyway switches to RUN_POLICY (safe).
  // 12 Dec 2026: that pace (about 4 MakeMyTrip/Goibibo pages a minute) was blocked after 8 minutes
  // even with the sites rested overnight, so the rested pace is now a moderate one: MakeMyTrip and
  // Goibibo in ONE lane, pages starting 30-45 s apart (about 1.6 a minute). Google has its own
  // lane and run (18-27 s apart).
  A.FAST_POLICY = Object.freeze({ retryDelayMinutes: 10, maxRetries: 6, gapMinMs: 30000, gapMaxMs: 45000, shared: true,
    siteFactor: Object.freeze({ google: 0.6 }) });
  A.REST_HOURS = 3;
  A.OTA_SITES = ["makemytrip", "goibibo"];
  /** When the sites are rested again: REST_HOURS after the last MakeMyTrip/Goibibo page (null = never loaded). */
  A.restedAt = (lastOtaPageAt) => (lastOtaPageAt ? lastOtaPageAt + A.REST_HOURS * 3600000 : null);
  /** "fast" when rested, otherwise "safe". */
  A.runModeAt = (lastOtaPageAt, nowMs) => (!lastOtaPageAt || nowMs >= A.restedAt(lastOtaPageAt) ? "fast" : "safe");
  /** The last MakeMyTrip/Goibibo page we know of: the stored time or a page of the previous run. */
  A.lastOtaPage = (state) => {
    let last = (state && state.lastOtaPageAt) || 0;
    for (const v of Object.values((state && state.items) || {})) if (v && A.OTA_SITES.includes(v.site) && v.at && v.at > last) last = v.at;
    return last || null;
  };
  // Defaults outside an open run window.
  A.RETRY_DELAY_MINUTES = 20;        // failed item retried 20 min later
  A.MAX_RETRIES = 2;                 // at most 2 retries per item per run
  // Rest between two MakeMyTrip/Goibibo pages (outside a run window; inside one RUN_POLICY
  // applies). Housr's own site has a shorter gap: see scheduler.js.
  A.GAP_MIN_MS = 50000;
  A.GAP_MAX_MS = 75000;
  A.LOAD_TIMEOUT_MS = 60000;         // tab must reach status "complete" within this
  A.PRICE_WAIT_MS = 25000;           // after load: wait at most this long for the price block to render
  A.READY_QUIET_MS = 1000;           // price block present AND page unchanged this long -> read it
  A.READY_SETTLE_MAX_MS = 4000;      // a page that never goes quiet (carousels) is read this long after ready
  A.REVIEW_WAIT_MS = 30000;          // max wait for the review page after clicking the room
  A.PRICE_READY_RX = /total for stay|taxes\s*&\s*fees\s*included|total amount to be paid|taxes\s*&\s*fees[\s\S]{0,70}?(?:BOOK THIS NOW|BOOK NOW|SELECT (?:ROOMS?|APARTMENTS?|VILLAS?|HOMES?|HOMESTAYS?|PROPERTY|PROPERTIES|UNITS?|BEDS?|COTTAGES?|STUDIOS?|SUITES?|COMBOS?)|VIEW \d+ (?:ROOMS?|APARTMENTS?|VILLAS?|HOMES?|HOMESTAYS?|PROPERTY|PROPERTIES|UNITS?|BEDS?|COTTAGES?|STUDIOS?|SUITES?) OPTIONS?|VIEW THIS COMBO)|not available for (?:the )?selected dates|you just missed it|this property is sold out|no rooms available/i;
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
  // requested check-in date (parsed by Parse.parseDates). Protects against a site silently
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
  // Run window: { startMs, endMs, slot, label }, created when Run now is pressed.
  // ---------------------------------------------------------------------------
  A.makeRunWindow = (startMs) => ({
    startMs, endMs: startMs + A.RUN_WINDOW_MINUTES * 60000, slot: `manual#${startMs}`, label: "Manual run"
  });

  /** runWindow if nowMs is inside it, otherwise null (no window, or it has closed). */
  A.windowAt = (nowMs, runWindow) => {
    const w = runWindow;
    if (!w || typeof w.startMs !== "number" || typeof w.endMs !== "number") return null;
    return nowMs >= w.startMs && nowMs < w.endMs ? w : null;
  };

  const windowClosed = (s) => ({ ...s, status: "failed", retryAt: null, reason: s.reason ? `${s.reason} (window closed)` : "window_closed" });

  /** A retry is only allowed if it is still inside the open run window. */
  A.limitRetryToWindow = (rec, nowMs, runWindow) => {
    if (!rec || rec.status !== "retry") return rec;
    const w = A.windowAt(nowMs, runWindow);
    if (w && rec.retryAt != null && rec.retryAt < w.endMs) return rec;
    return windowClosed(rec);
  };

  /** Retries still pending when the run window has closed become failures (window closed). */
  A.expireRetries = (items, nowMs, runWindow) => {
    const w = A.windowAt(nowMs, runWindow);
    let changed = false;
    const out = {};
    for (const [k, s] of Object.entries(items || {})) {
      if (s && s.status === "retry" && (!w || (s.retryAt != null && s.retryAt >= w.endMs) || (s.at != null && s.at < w.startMs))) {
        out[k] = windowClosed(s);
        changed = true;
      } else out[k] = s;
    }
    return changed ? out : items;
  };

  // A queue still waiting after the run window has closed is only dropped when the run has also
  // loaded no page for this long: the run was interrupted (Chrome closed, computer asleep), not
  // merely long. A live run always finishes its first pass.
  A.STALE_RUN_MINUTES = 30;

  /**
   * A run's work after its window has closed: pending retries expire, and queued pages of an
   * interrupted run (no page for STALE_RUN_MINUTES) are dropped (failed, window closed), so a run
   * is never resumed hours or days later. Returns { queue, items }, unchanged (same objects) when
   * there is nothing to close.
   */
  A.closeExpiredRun = (state, nowMs) => {
    const queue = state.queue || [];
    let items = A.expireRetries(state.items || {}, nowMs, state.runWindow);
    if (!queue.length || A.windowAt(nowMs, state.runWindow)) return { queue, items };
    let lastActivity = (state.runWindow && state.runWindow.startMs) || 0;
    for (const s of Object.values(items)) if (s && s.at != null && s.at > lastActivity) lastActivity = s.at;
    if (nowMs - lastActivity < A.STALE_RUN_MINUTES * 60000) return { queue, items };
    items = { ...items };
    for (const it of queue) {
      const cur = items[it.key];
      if (cur && cur.status === "pending") items[it.key] = { ...cur, status: "failed", retryAt: null, reason: "window_closed" };
    }
    return { queue: [], items };
  };

  /**
   * True while a run still has work the 1-minute tick must look after: queued pages, retries
   * (pending ones inside the window, or ones that must still be closed off) or unsent rows.
   * When false the tick alarm is not needed.
   */
  A.runWorkPending = (state, nowMs) => {
    if (!state) return false;
    if ((state.queue || []).length || (state.outbox || []).length) return true;
    return Object.values(state.items || {}).some((s) => s && s.status === "retry");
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

  // Compare the URL the tab ended on with the requested dates.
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

  // MakeMyTrip's bot wall (seen live 10 Dec 2026): the whole page is just "200-OK".
  const BARE_STATUS_RX = /^\s*(?:\d{3}\s*-?\s*(?:OK|Error|Forbidden)?|OK)\s*$/i;

  A.CAPTCHA_RX = CAPTCHA_RX;
  A.BARE_STATUS_RX = BARE_STATUS_RX;

  /**
   * Runs INSIDE the hotel page (injected with chrome.scripting.executeScript, so it must not use
   * anything outside its own body). Resolves once the price block, a sold-out notice or a
   * captcha is on the page AND the page has stopped changing; or when maxMs passes.
   * Replaces a fixed "wait 4 s, then poll every 2.5 s": a fast page is read as soon as it is
   * complete, a slow one still gets up to maxMs, and every rate plan has rendered when we read.
   * opts: { readySrc, readyFlags, captchaSrc, bareSrc, needName, quietMs, settleMaxMs, maxMs, tickMs, bareAfterMs }
   */
  A.readWhenReady = function readWhenReady(opts) {
    const READY = new RegExp(opts.readySrc, opts.readyFlags || "i");
    const CAPTCHA = new RegExp(opts.captchaSrc, "i");
    const BARE = new RegExp(opts.bareSrc, "i");
    const SOLD = /sold\s*out/i;
    // Google Maps place panel: name, stars, number of reviews, address (from fixed aria labels).
    const google = () => {
      const main = document.querySelector('[role="main"][aria-label]');
      const label = (el) => (el && el.getAttribute && el.getAttribute("aria-label")) || "";
      const q = (sel) => (main && main.querySelector(sel)) || null;
      return {
        list: !!document.querySelector('[role="feed"]'),
        name: label(main).trim(),
        stars: label(q('[role="img"][aria-label*="star"]')).trim(),
        reviews: label(q('[role="img"][aria-label*="review"]')).trim(),
        address: label(q('[aria-label^="Address:"]')).replace(/^Address:\s*/, "").trim(),
        website: label(q('[aria-label^="Website:"]')).replace(/^Website:\s*/, "").trim()
      };
    };
    const snap = () => ({
      title: document.title,
      h1: (document.querySelector("h1") || {}).innerText || "",
      text: document.body ? document.body.innerText : "",
      ...(opts.google ? { google: google() } : {})
    });
    return new Promise((resolve) => {
      const start = Date.now();
      let lastChange = start, readySince = null, done = false, timer = null, obs = null;
      const finish = (state) => {
        if (done) return;
        done = true;
        if (obs) obs.disconnect();
        clearInterval(timer);
        resolve({ ...snap(), state, waitedMs: Date.now() - start });
      };
      try {
        obs = new MutationObserver(() => { lastChange = Date.now(); });
        obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
      } catch (e) { obs = null; }
      const check = () => {
        const now = Date.now();
        const f = snap();
        const head = f.title + "\n" + f.text.slice(0, 2000);
        if (CAPTCHA.test(head)) return finish("blocked");
        if (BARE.test(f.text) && now - start >= (opts.bareAfterMs == null ? 3000 : opts.bareAfterMs)) return finish("blocked");
        const ready = opts.google
          ? f.google.list || (f.google.name !== "" && (f.google.address !== "" || f.google.stars !== ""))
          : (READY.test(f.text) || SOLD.test(f.text)) && (!opts.needName || f.h1.trim() !== "");
        if (ready) {
          if (readySince == null) readySince = now;
          if (now - lastChange >= opts.quietMs || now - readySince >= opts.settleMaxMs) return finish("ready");
        } else readySince = null;
        if (now - start >= opts.maxMs) finish("timeout");
      };
      timer = setInterval(check, opts.tickMs || 300);
      check();
    });
  };

  /** Arguments for readWhenReady on `site` (OTA pages must show the hotel name before we read). */
  A.readyOptions = (site) => ({
    readySrc: A.PRICE_READY_RX.source, readyFlags: A.PRICE_READY_RX.flags,
    captchaSrc: CAPTCHA_RX.source, bareSrc: BARE_STATUS_RX.source,
    needName: site !== "housr" && site !== "google", google: site === "google",
    quietMs: A.READY_QUIET_MS, settleMaxMs: A.READY_SETTLE_MAX_MS, maxMs: A.PRICE_WAIT_MS
  });

  // Block / error pages are short. On a full hotel page, words like "forbidden" or "service
  // unavailable" are house rules or amenities ("Pets are forbidden"), never a block.
  A.SHORT_PAGE_CHARS = 1500;
  A.detectBlock = (title, text) => {
    const body = String(text || "");
    const head = `${title || ""}\n${body.slice(0, 2000)}`;
    if (CAPTCHA_RX.test(head)) return "captcha";
    if (BLOCKED_RX.test(String(title || "")) || (body.trim().length < A.SHORT_PAGE_CHARS && BLOCKED_RX.test(head))) return "blocked";
    if (BARE_STATUS_RX.test(String(text || ""))) return "blocked";
    if (String(text || "").trim().length < 200) return "empty_page";
    return null;
  };

  // ---------------------------------------------------------------------------
  // Site cooldown: when a site shows a captcha or a block page, stop sending it pages for a
  // while and keep working on the other sites. Hammering a site that is blocking us only
  // makes the block longer (and we never try to get past it).
  // ---------------------------------------------------------------------------
  // soft_block: the site serves empty "removed listing" pages for every hotel (seen on Goibibo,
  // 10 Dec 2026) instead of a captcha. Decided by Scheduler.classifyResult.
  A.BLOCK_REASONS = ["captcha", "blocked", "soft_block"];
  // Default pause; the run passes its own (Scheduler.cooldownMinutes: 30 min, then 45 min).
  A.SITE_COOLDOWN_MINUTES = 30;

  /**
   * New cooldown map after a result: a block starts/extends the pause of `key` (the site's lane,
   * e.g. MakeMyTrip + Goibibo together); a save clears it. opts: { key = site, minutes }.
   */
  A.updateCooldowns = (cooldowns, site, result, nowMs, { key = site, minutes = A.SITE_COOLDOWN_MINUTES } = {}) => {
    const next = { ...(cooldowns || {}) };
    if (!site) return next;
    if (result && A.BLOCK_REASONS.includes(result.reason)) next[key] = nowMs + minutes * 60000;
    else if (result && result.ok) { delete next[key]; delete next[site]; }
    return next;
  };

  /** What a block page said (title + start of the text), for the error log: no page, no clue. */
  A.blockEvidence = (frame) => {
    const title = String((frame && frame.title) || "").replace(/\s+/g, " ").trim().slice(0, 80);
    const text = String((frame && frame.text) || "").replace(/\s+/g, " ").trim().slice(0, 160);
    let host = "";
    try { host = new URL(String((frame && frame.url) || "")).hostname; } catch (e) {}
    return [host, title && `title "${title}"`, `text "${text}"`].filter(Boolean).join(" · ");
  };

  /** Stable id of one capture: run + link + night (no run id → no id, the sheet then always saves). */
  A.captureId = (runId, item, dates) => {
    if (runId == null || runId === "" || !item || !dates) return "";
    const link = item.key || (item.kind === "comp" ? A.compKey(item.comp_id, item.site) : `${item.property}|${item.site}`);
    return `${runId}|${link}|${dates.checkin}`;
  };

  /** A search-results page (many hotels) is never the hotel we asked for. */
  A.isSearchResultsPage = (url, site) => {
    const u = String(url || "");
    if (site === "makemytrip") return /makemytrip\.com\/hotels\/hotel-listing/i.test(u);
    if (site === "goibibo") return /goibibo\.com\/hotels\/(?:find-hotels-in|hotels-in-)[^/]*\/?/i.test(u) || /goibibo\.com\/hotels\/?(?:\?|$)/i.test(u);
    return false;
  };

  // ---------------------------------------------------------------------------
  // Is this page really the hotel we asked for?
  // Live 10 Dec 2026: a dead Goibibo listing (Saltstayz Express, One Tree Arjun Marg) shows a
  // generic page titled "Book Cheap Flights, ..." with NO hotel name and "This Property is Sold Out",
  // which would otherwise be saved as "sold out" every day. A real sold-out page carries the name.
  // ---------------------------------------------------------------------------
  const NAME_STOP = new Set(("the a an and of by at in on near opp hotel hotels stay stays inn residency residences " +
    "suites suite rooms room service serviced apartments apartment studios studio home homes homestay luxe luxury " +
    "premier premium boutique express select super collection golf course road rd sector sec phase city center centre " +
    "gurugram gurgaon pune hyderabad bangalore bengaluru vizag visakhapatnam india").split(" "));
  const normName = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
  /** Distinctive words of a hotel name (e.g. "Bed & Oats Luxe Stay @GolfCourse" -> ["oats","golfcourse"]). */
  A.nameTokens = (name) => [...new Set(normName(name).split(" ").filter((w) => w && !NAME_STOP.has(w) && (w.length >= 3 || /^\d{2,}$/.test(w))))];
  A.GENERIC_TITLE_RX = /^\s*(?:book cheap flights|goibibo|makemytrip|mmt)\b|^\s*$/i;
  /** Page header (title, h1, top of the page) mentions at least one distinctive word of the name. */
  A.pageShowsHotel = (name, frame) => {
    const tokens = A.nameTokens(name);
    if (!tokens.length) return true;
    const hay = " " + normName([(frame && frame.title) || "", (frame && frame.h1) || "", String((frame && frame.text) || "").slice(0, 1500)].join(" ")) + " ";
    return tokens.some((t) => hay.includes(" " + t + " "));
  };
  /** OTA hotel page that never named a hotel: a dead/removed listing, not a sold-out night. */
  A.isDeadListing = (site, frame) => (site === "goibibo" || site === "makemytrip") &&
    !String((frame && frame.h1) || "").trim() && A.GENERIC_TITLE_RX.test(String((frame && frame.title) || ""));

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
    if (block) return { ok: false, reason: block, evidence: A.blockEvidence(frame) };

    // Not bookable tonight (the site then advertises OTHER dates' prices): record as sold out,
    // never as a price.
    // MakeMyTrip sends a hotel-details link to the city search results when the hotel has no
    // room that night (seen live 10 Dec 2026, Bloom HSR Sector 3; Goibibo said "Sold Out" for the
    // same night). Decide that from the URL, never from "Sold Out" text of OTHER hotels in the list.
    const redirectedToListing = item.site === "makemytrip" && /\/hotel-details/i.test(String(item.url || "")) &&
      /\/hotel-listing/i.test(String((frame && frame.url) || ""));
    if (!redirectedToListing && A.isSearchResultsPage(frame && frame.url, item.site)) return { ok: false, reason: "wrong_page" };
    if (!redirectedToListing && item.site !== "housr") {
      if (A.isDeadListing(item.site, frame)) return { ok: false, reason: "listing_unavailable" };
      if (item.kind === "comp" && !A.pageShowsHotel(item.competitor || item.property, frame)) return { ok: false, reason: "wrong_hotel" };
    }
    const notAvailable = redirectedToListing || Parse.isNotAvailable(text, item.site);
    let d;
    if (notAvailable) d = {};
    else if (A.REVIEW_SITES.includes(item.site)) {
      // The payable amount (coupon applied) only appears on the booking review page.
      const review = frame && frame.review && Parse.extractReview(frame.review.text, item.site);
      if (!review) return { ok: false, reason: (frame && frame.review && frame.review.reason) || "review_not_reached" };
      d = review;
    } else d = Parse.extract(text, item.site);
    if (!notAvailable && !d.from_offer && !d.from_review && d.final != null &&
        (item.site === "housr" || !/Total Amount to be paid|Amount Payable/i.test(text))) {
      // A number found by the loose review-page patterns on a hotel page is not trustworthy.
      // On letsbook.me only a complete rate-plan block (price + taxes + total that add up) counts.
      return { ok: false, reason: "no_price" };
    }
    // Sold out only from an explicit "this hotel is not bookable tonight" signal (Parse.isNotAvailable
    // or the MakeMyTrip redirect). Loose words anywhere on the page ("Breakfast not available",
    // one Suite plan "Sold Out", other hotels in a list) must never mark the night sold out:
    // that page is a failure and gets retried.
    const soldOut = notAvailable;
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

  // Competitors (comp sets) are read on MakeMyTrip and Goibibo only.
  A.COMP_SITES = ["makemytrip", "goibibo"];
  // Sites a RUN loads for competitors. MakeMyTrip only (12 Dec 2026): Goibibo is the same company
  // and nearly the same price, and every page counts toward the same block limit.
  A.COMP_RUN_SITES = ["makemytrip"];
  // Competitors can be read in rotation: the comp sets are split into this many groups and a run
  // reads one group, so each competitor is refreshed every COMP_GROUPS runs. 1 = every comp set in
  // every run (chosen 12 Dec 2026: complete competitor prices each day).
  A.COMP_GROUPS = 1;
  /**
   * Comp set ids (sorted) of group `g` of `n`. The sets are shared out so every group has about
   * the same number of pages to load: biggest set first, each to the group that is lightest so far.
   */
  A.compGroupSets = (comps, g, n = A.COMP_GROUPS) => {
    const pages = new Map();
    for (const c of (comps && comps.competitors) || []) {
      if (!c || c.is_active === false || !c.comp_set_id) continue;
      pages.set(c.comp_set_id, (pages.get(c.comp_set_id) || 0) + A.compItems(c, A.COMP_RUN_SITES).length);
    }
    const ids = [...pages.keys()].sort((x, y) => pages.get(y) - pages.get(x) || (x < y ? -1 : 1));
    const groups = Array.from({ length: n }, () => ({ load: 0, ids: [] }));
    for (const id of ids) {
      const lightest = groups.reduce((best, grp) => (grp.load < best.load ? grp : best), groups[0]);
      lightest.ids.push(id); lightest.load += pages.get(id);
    }
    return groups[((Number(g) || 0) % n + n) % n].ids.sort();
  };
  /** `comps` reduced to the competitors of group `g` (rules kept). */
  A.pickCompGroup = (comps, g, n = A.COMP_GROUPS) => {
    if (!comps) return comps;
    const keep = new Set(A.compGroupSets(comps, g, n));
    return { ...comps, competitors: (comps.competitors || []).filter((c) => c && keep.has(c.comp_set_id)) };
  };
  /** The group the NEXT run should read: the following one once most of this run's competitor pages were read. */
  A.nextCompGroup = (group, items, n = A.COMP_GROUPS) => {
    const comp = Object.values(items || {}).filter((v) => v && v.kind === "comp");
    if (!comp.length) return (Number(group) || 0) % n;
    const ok = comp.filter((v) => v.status === "ok").length;
    return ok / comp.length >= 0.8 ? ((Number(group) || 0) + 1) % n : (Number(group) || 0) % n;
  };
  A.COMP_HOSTS = { makemytrip: /(^|\.)makemytrip\.com$/i, goibibo: /(^|\.)goibibo\.com$/i };
  A.compKey = (compId, site) => `comp|${compId}|${site}`;
  // Fields a competitor item carries through the queue and retries.
  A.COMP_FIELDS = ["kind", "comp_id", "comp_set_id", "competitor"];

  /** Work items for one competitor (only valid https links on the right OTA). */
  A.compItems = (c, sites = A.COMP_SITES) => {
    const out = [];
    if (!c || c.is_active === false || !c.comp_id || !c.competitor) return out;
    for (const site of sites) {
      const url = String(c[site + "_url"] || "").trim();
      if (!url) continue;
      let u;
      try { u = new URL(url); } catch (e) { continue; }
      if (u.protocol !== "https:" || !A.COMP_HOSTS[site].test(u.hostname)) continue;
      out.push({ key: A.compKey(c.comp_id, site), kind: "comp", comp_id: c.comp_id, comp_set_id: c.comp_set_id || "",
        competitor: c.competitor, property: c.competitor, city: c.city || "", site, url });
    }
    return out;
  };

  /**
   * All Housr properties first (so a block later in the run never costs our own prices), then
   * the competitors, comp set by comp set in the order of our properties. A comp set shared by
   * two Housr properties is read once. Competitors are loaded on COMP_RUN_SITES only.
   */
  A.buildItems = (properties, comps) => {
    const items = [];
    const competitors = (comps && Array.isArray(comps.competitors)) ? comps.competitors : [];
    const rules = (comps && Array.isArray(comps.rules)) ? comps.rules : [];
    const setsDone = new Set();
    const addSet = (setId) => {
      if (!setId || setsDone.has(setId)) return;
      setsDone.add(setId);
      for (const c of competitors) if (c && c.comp_set_id === setId) compItems.push(...A.compItems(c, A.COMP_RUN_SITES));
    };
    const compItems = [];
    for (const p of properties || []) {
      if (!p || !p.is_active || !p.property_name) continue;
      for (const site of A.SITES) {
        const url = String(p[site + "_url"] || "").trim();
        if (!url) continue;
        try { new URL(url); } catch (e) { continue; }
        items.push({ key: A.itemKey(p.property_name, site), property: p.property_name, city: p.city || "", site, url });
      }
      for (const r of rules) if (r && r.housr_property === p.property_name) addSet(r.comp_set_id);
    }
    for (const c of competitors) if (c) addSet(c.comp_set_id);
    return items.concat(compItems);
  };

  // ---------------------------------------------------------------------------
  // Google star rating of each Housr property (the rating only, no reviews), from its Google
  // Maps place page. No API: the page Google opens for "<property> <city>", the same as a person
  // searching Maps. Its name and address must match our property, otherwise nothing is saved
  // (Google names differ: "Housr Wakad" is "Housr Co-living In Pune" on Wakad Rd, seen 11 Dec 2026).
  // ---------------------------------------------------------------------------
  A.GOOGLE_SITE = "google";
  A.googleKey = (property) => `google|${property}`;
  A.googleQuery = (name, city) => {
    const n = String(name || "").trim(), c = String(city || "").trim();
    const q = /housr/i.test(n) ? n : `Housr ${n}`;
    return c && !normName(q).split(" ").includes(normName(c)) ? `${q} ${c}` : q;
  };
  // Properties whose Google name is too different for a name search, pinned to their Google
  // place id. Each was checked on 11 Dec 2026 by address and by the map position of our
  // MakeMyTrip listing (Mega Mall has none: its booking page is named "Housr Sector 28 Golf Course Road").
  A.GOOGLE_PLACES = {
    "Housr 47 SS Plaza": "ChIJp0Kp4F0ZDTkRn_FzTwoYcEg",           // "Housr sector 47", Plot 73, Sector 47
    "Housr 50 Sia Life": "ChIJR7Kv39eTyzsR4rXE5tAUOFA",           // "Housr Coliving", Plot 151-152, Kondapur
    "Housr Coliving South City-I": "ChIJ4RoGqj0ZDTkRaMzzNiaftHw", // "Housr Coliving Signature Tower", South City I
    "Housr Homes 28 Mega Mall": "ChIJufCEpOQZDTkR6aL0ka8Uqxk",    // "Housr Sector 28 Golf Course Road", Plot 79
    "Housr Malibu Town": "ChIJcx52W14jDTkRStVkXMBbnrE"            // "Housr Malibu", Malibu Towne, Sector 47
  };
  A.googleUrl = (name, city) => A.GOOGLE_PLACES[name]
    ? "https://www.google.com/maps/place/?hl=en&q=place_id:" + A.GOOGLE_PLACES[name]
    : "https://www.google.com/maps/search/?api=1&hl=en&query=" + encodeURIComponent(A.googleQuery(name, city));
  /** One Google item per active Housr property (read after the property pages). */
  A.googleItems = (properties) => (properties || [])
    .filter((p) => p && p.is_active && p.property_name)
    .map((p) => ({ key: A.googleKey(p.property_name), kind: "google", property: p.property_name, city: p.city || "", site: A.GOOGLE_SITE,
                   url: A.googleUrl(p.property_name, p.city), ...(A.GOOGLE_PLACES[p.property_name] ? { pinned: true } : {}) }));

  const GOOGLE_STOP = new Set(["housr", "coliving", "living"]);
  /**
   * Is the Google place our property? It must be a Housr place; every distinctive word of our
   * name (not the city) must be in its name or address; and our number (38, 78 ...) must be its
   * number when its name has one ("Housr 38 Kondapur" is never "Housr 50 Kondapur").
   */
  A.googlePlaceMatches = (property, city, place) => {
    if (!place || !place.name) return false;
    const name = normName(place.name);
    if (!name.split(" ").includes("housr") && !/housr/i.test(String(place.website || ""))) return false;
    const cityWords = new Set(normName(city).split(" "));
    const words = A.nameTokens(property).filter((w) => !GOOGLE_STOP.has(w) && !cityWords.has(w));
    const ours = words.filter((w) => /^\d+$/.test(w));
    const theirs = name.split(" ").filter((w) => /^\d{2,}$/.test(w));
    if (ours.length && theirs.length && !ours.some((n) => theirs.includes(n))) return false;
    const hay = ` ${name} ${normName(place.address)} `;
    return words.filter((w) => !/^\d+$/.test(w)).every((w) => hay.includes(` ${w} `));
  };
  /** "3.9 stars" -> 3.9 (null when missing or not 1-5). */
  A.parseGoogleStars = (label) => {
    const m = /(\d(?:[.,]\d)?)\s*star/i.exec(String(label || ""));
    const v = m ? parseFloat(m[1].replace(",", ".")) : NaN;
    return v >= 1 && v <= 5 ? v : null;
  };
  /** "1,221 reviews" -> 1221. */
  A.parseGoogleCount = (label) => {
    const m = /([\d.,]+)\s*review/i.exec(String(label || ""));
    const v = m ? parseInt(m[1].replace(/[.,]/g, ""), 10) : NaN;
    return Number.isFinite(v) ? v : null;
  };

  /** Load the Google place page and turn its stars into a "saveReviews" row (site google, no reviews). */
  A.captureGoogle = async (item, deps) => {
    let frame;
    try { frame = await deps.openAndExtract(item.url, A.GOOGLE_SITE); }
    catch (e) { return { ok: false, reason: (e && e.reason) || "timeout", ...(e && e.evidence ? { evidence: e.evidence } : {}) }; }
    const block = A.detectBlock(frame && frame.title, frame && frame.text);
    if (block && block !== "empty_page") return { ok: false, reason: block, evidence: A.blockEvidence(frame) };
    const g = (frame && frame.google) || {};
    if (!g.name || g.list) return { ok: false, reason: "place_not_found" };
    // A pinned place was matched by hand; it only has to still be a Housr place.
    const isHousr = /housr/i.test(String(g.name)) || /housr/i.test(String(g.website || ""));
    if (A.GOOGLE_PLACES[item.property] ? !isHousr : !A.googlePlaceMatches(item.property, item.city, g)) return { ok: false, reason: "wrong_place", evidence: `Google showed "${String(g.name).slice(0, 60)}"` };
    const rating = A.parseGoogleStars(g.stars);
    if (rating == null) return { ok: false, reason: "no_rating" };
    const payload = {
      token: deps.token, action: "saveReviews", property: item.property, city: item.city || "", site: A.GOOGLE_SITE,
      rating, scale: 5, label: "", ratings_count: A.parseGoogleCount(g.reviews), reviews_count: null, reviews_json: "[]",
      capture_id: A.captureId(deps.runId, item, deps.dates)
    };
    return { ok: true, action: "saved", saves: [{ id: payload.capture_id, payload, bestEffort: false }] };
  };

  // ---------------------------------------------------------------------------
  // What a run loads. MakeMyTrip + Goibibo allow ~12 pages per 10 min (scheduler.js), so a run's
  // length is its number of MakeMyTrip/Goibibo pages: our 21 properties are ~42 (about 35 min),
  // the 85 linked competitors ~170 (about 2 h 20 min; comp sets v2, 11 Dec 2026). Rested (fast
  // pace) the same pages take about a third of that. Separate runs give the same data, never faster.
  //   own   = our properties on every site (Housr, MakeMyTrip, Goibibo)
  //   comps = competitor pages only
  //   all   = both (the original Run now)
  // ---------------------------------------------------------------------------
  //   google = Google stars of our properties only (no MakeMyTrip/Goibibo page; run without a VPN)
  A.RUN_SCOPES = ["own", "comps", "all", "google"];
  A.SCOPE_LABEL = { own: "Our prices", comps: "Competitors", all: "Everything", google: "Google stars" };
  /** Known scope or "all" (anything else, e.g. an old popup sending no scope). */
  A.normalizeScope = (scope) => (A.RUN_SCOPES.includes(scope) ? scope : "all");
  /** Items of `scope` from buildItems' list, run order kept. */
  A.filterScope = (items, scope) => {
    const sc = A.normalizeScope(scope);
    if (sc === "all") return items || [];
    if (sc === "google") return [];
    return (items || []).filter((it) => (sc === "comps") === (it && it.kind === "comp"));
  };

  /** Competitor price row for the Apps Script "saveCompPrice" action (price + rating from one page). */
  A.buildCompPayload = (token, item, price, rating, dates, runId) => ({
    token,
    action: "saveCompPrice",
    run_id: runId == null ? "" : String(runId),
    checkin: dates.checkin,
    checkout: dates.checkout,
    comp_id: item.comp_id,
    comp_set_id: item.comp_set_id || "",
    competitor: item.competitor,
    city: item.city || "",
    site: item.site,
    listed: price.listed ?? null,
    property_discount: price.property_discount ?? null,
    after_discount: price.after_discount ?? null,
    coupon_name: price.coupon_name || "",
    coupon_amount: price.coupon_amount ?? null,
    taxes: price.taxes ?? null,
    final: price.final ?? null,
    sold_out: price.sold_out === "YES" ? "YES" : "NO",
    rating: rating && rating.rating != null ? rating.rating : null,
    scale: rating && rating.scale ? rating.scale : 5,
    ratings_count: rating && rating.ratings_count != null ? rating.ratings_count : null,
    reviews_count: rating && rating.reviews_count != null ? rating.reviews_count : null,
    logged_in: price.logged_in || ""
  });

  // ---------------------------------------------------------------------------
  // Retry decisions
  // ---------------------------------------------------------------------------
  // prev: item state before this attempt ({attempts}) ; returns the new item state.
  A.recordResult = (prev, { ok, reason, nowMs, action, policy }) => {
    const attempts = ((prev && prev.attempts) || 0) + 1;
    const base = { property: prev.property, city: prev.city, site: prev.site, url: prev.url, attempts, at: nowMs };
    for (const k of A.COMP_FIELDS) if (prev[k] !== undefined) base[k] = prev[k];
    if (ok) return { ...base, status: "ok", reason: action || "saved", retryAt: null };
    if (A.NO_RETRY_REASONS.includes(reason)) return { ...base, status: "failed", reason, retryAt: null };
    const retriesUsed = attempts - 1;
    const policyMax = policy && policy.maxRetries != null ? policy.maxRetries : A.MAX_RETRIES;
    const maxRetries = A.RETRY_LIMITS[reason] != null ? Math.min(policyMax, A.RETRY_LIMITS[reason]) : policyMax;
    const delayMinutes = policy && policy.retryDelayMinutes != null ? policy.retryDelayMinutes : A.RETRY_DELAY_MINUTES;
    if (retriesUsed < maxRetries) {
      return { ...base, status: "retry", reason, retryAt: nowMs + delayMinutes * 60000 };
    }
    return { ...base, status: "failed", reason, retryAt: null };
  };

  /** Every item waiting for a retry, oldest retry time first, as work items carrying retryAt. */
  A.pendingRetries = (items) =>
    Object.entries(items || {})
      .filter(([, s]) => s && s.status === "retry" && s.retryAt != null)
      .sort((a, b) => a[1].retryAt - b[1].retryAt)
      .map(([key, s]) => {
        const it = { key, property: s.property, city: s.city, site: s.site, url: s.url, retryAt: s.retryAt };
        for (const k of A.COMP_FIELDS) if (s[k] !== undefined) it[k] = s[k];
        return it;
      });

  A.dueRetries = (items, nowMs) => A.pendingRetries(items).filter((it) => it.retryAt <= nowMs);

  A.nextRetryAt = (items) => {
    let best = null;
    for (const s of Object.values(items || {})) if (s && s.status === "retry" && s.retryAt != null && (best == null || s.retryAt < best)) best = s.retryAt;
    return best;
  };

  A.lockIsStale = (lock, nowMs) => !lock || !lock.heartbeat || nowMs - lock.heartbeat > A.LOCK_STALE_MS;

  /** Retry/pace settings: RUN_POLICY inside the open run window, the defaults outside it. */
  A.policyAt = (nowMs, runWindow, mode) =>
    A.windowAt(nowMs, runWindow) ? (mode === "fast" ? A.FAST_POLICY : A.RUN_POLICY) : { shared: true, retryDelayMinutes: A.RETRY_DELAY_MINUTES, maxRetries: A.MAX_RETRIES, gapMinMs: A.GAP_MIN_MS, gapMaxMs: A.GAP_MAX_MS };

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
  A.NO_RETRY_REASONS = ["needs_booking_link", "bad_url", "settings_missing", "wrong_hotel", "wrong_place"];

  /** Failures that are almost always permanent get fewer retries than the run policy allows.
   *  Live 11 Dec 2026: two removed listings (One Tree Stays Arjun Marg on MakeMyTrip, Saltstayz
   *  Express on Goibibo) were reloaded every 10 min, 6 times each, for the same "listing not found".
   *  One retry still rescues a page that was only slow to show the hotel name. */
  A.RETRY_LIMITS = { listing_unavailable: 1, place_not_found: 1, no_rating: 1 };

  /** housrstays.com pages are brochures without prices; Housr prices need the letsbook.me booking link. */
  A.needsBookingLink = (item) => {
    if (item.site !== "housr") return false;
    try { return /(^|\.)housrstays\.com$/i.test(new URL(item.url).hostname); } catch (e) { return false; }
  };

  /**
   * Load one page and turn it into sheet rows, WITHOUT saving them.
   * Returns { ok: false, reason } or { ok: true, action, saves: [{ id, payload, bestEffort }] }.
   * The run hands `saves` to the outbox (sent in the background); processItem saves them inline.
   */
  A.captureItem = async (item, deps) => {
    const { Parse, dates } = deps;
    if (item.site === A.GOOGLE_SITE) return A.captureGoogle(item, deps);
    if (A.needsBookingLink(item)) return { ok: false, reason: "needs_booking_link" };
    let pageUrl;
    try { pageUrl = A.buildSiteUrl(item.url, item.site, dates); }
    catch (e) { return { ok: false, reason: "bad_url" }; }

    let frame;
    try { frame = await deps.openAndExtract(pageUrl, item.site); }
    catch (e) { return { ok: false, reason: (e && e.reason) || "timeout", ...(e && e.evidence ? { evidence: e.evidence } : {}) }; }

    const cap = A.buildCapture({ token: deps.token, item, dates, frame, Parse });
    if (!cap.ok) return cap;

    // When the price came from the review page, the dates that matter are the review page's.
    const checkedUrl = (frame.review && frame.review.url) || frame.url || pageUrl;
    const dateProblem = A.verifyFinalUrlDates(checkedUrl, dates, Parse.parseDates);
    if (dateProblem) return { ok: false, reason: dateProblem };

    // One id per run + link + night: if a save reached the sheet but its reply was lost, the
    // retry is recognised by the sheet and not written twice.
    const captureId = A.captureId(deps.runId, item, dates);

    if (item.kind === "comp") {
      // Competitor: price and rating go to Comp_Raw only (never the Housr Raw/Summary/Reviews sheets).
      const rating = Parse.extractReviews(frame.text || "", item.site);
      const payload = { ...A.buildCompPayload(deps.token, item, cap.payload, rating, dates, deps.runId), capture_id: captureId };
      return { ok: true, action: A.saveAction(payload), saves: [{ id: captureId, payload, bestEffort: false }] };
    }
    const payload = { ...cap.payload, capture_id: captureId };
    const saves = [{ id: captureId, payload, bestEffort: false }];
    // Reviews are best-effort: they never change the price result.
    if (cap.reviews) saves.push({ id: captureId + "|reviews", payload: cap.reviews, bestEffort: true });
    return { ok: true, action: A.saveAction(payload), saves };
  };

  /** Load, read and save one item inline (the run itself uses captureItem + the outbox). */
  A.processItem = async (item, deps) => {
    const cap = await A.captureItem(item, deps);
    if (!cap.ok) return cap;
    const [main, ...extra] = cap.saves;
    const saved = await A.postCapture(deps.fetch, deps.postUrl, main.payload);
    if (!saved.ok) return { ok: false, reason: saved.reason };
    for (const x of extra) {
      try { await A.postCapture(deps.fetch, deps.postUrl, x.payload, { attempts: 1 }); } catch (e) { /* best-effort */ }
    }
    return saved;
  };

  // ---------------------------------------------------------------------------
  // Outbox: captured rows waiting to be written to the sheet.
  // Saving takes 2-3 s per row (Apps Script). The run puts rows here and loads the next page;
  // rows are sent while the sites rest between pages. The outbox lives in chrome.storage, so a
  // worker restart loses nothing, and every row carries a capture_id, so re-sending a row whose
  // reply was lost never writes it twice.
  // Entry: { id, key, runId, payload, bestEffort, attempts, nextAt, queuedAt }
  // ---------------------------------------------------------------------------
  A.OUTBOX_BACKOFF_MS = [60000, 120000, 300000, 600000, 900000];
  A.OUTBOX_MAX_ATTEMPTS = 6;          // network/5xx failures: try for ~35 min, then give up
  A.OUTBOX_MAX_DELAY_MS = 60000;      // a row never waits longer than this behind page loads
  A.SAVE_BUDGET_MS = 4000;           // a row is only started if a site rest has at least this long left

  /** "sold_out" or "saved": what the item shows once its row is captured. */
  A.saveAction = (payload) => (payload && payload.sold_out === "YES" ? "sold_out" : "saved");

  /** Add rows for `key` (replacing rows with the same id), oldest first. */
  A.outboxAdd = (outbox, saves, { key, runId, nowMs }) => {
    const ids = new Set(saves.map((x) => x.id));
    const kept = (outbox || []).filter((e) => !ids.has(e.id));
    return kept.concat(saves.map((x) => ({ id: x.id, key, runId, payload: x.payload, bestEffort: !!x.bestEffort, attempts: 0, nextAt: nowMs, queuedAt: nowMs })));
  };

  /** The oldest row that may be sent now, or null. */
  A.outboxNext = (outbox, nowMs) => (outbox || []).find((e) => e.nextAt <= nowMs) || null;

  /** True when a row has waited longer than OUTBOX_MAX_DELAY_MS and must go before the next page. */
  A.outboxOverdue = (outbox, nowMs) => (outbox || []).some((e) => e.nextAt <= nowMs && nowMs - e.queuedAt >= A.OUTBOX_MAX_DELAY_MS);

  /**
   * Outbox after sending row `id` with `result` (from postCapture).
   * Returns { outbox, done } where done = { entry, ok, action } once the row is finished
   * (saved, rejected by the sheet, or out of attempts) and null while it waits for another try.
   */
  A.outboxAfterSend = (outbox, id, result, nowMs) => {
    const list = outbox || [];
    const entry = list.find((e) => e.id === id);
    if (!entry) return { outbox: list, done: null };
    let rest = list.filter((e) => e.id !== id);
    if (result.ok) return { outbox: rest, done: { entry, ok: true, action: result.action } };
    const attempts = entry.attempts + 1;
    if (result.transient && !entry.bestEffort && attempts < A.OUTBOX_MAX_ATTEMPTS) {
      const wait = A.OUTBOX_BACKOFF_MS[Math.min(attempts - 1, A.OUTBOX_BACKOFF_MS.length - 1)];
      return { outbox: rest.concat({ ...entry, attempts, nextAt: nowMs + wait }), done: null };
    }
    // Finished without saving. A price that could not be saved takes its reviews row with it.
    if (!entry.bestEffort) rest = rest.filter((e) => !(e.bestEffort && e.key === entry.key && e.runId === entry.runId));
    return { outbox: rest, done: { entry, ok: false } };
  };

  /**
   * Items after a row is finished. Only the price row of the current run changes its item:
   * saved -> the item shows the sheet's action; not saved -> the item fails as save_failed and is
   * retried like any failed page (the failed save replaces the capture as that attempt's result).
   */
  A.applySaveResult = (state, done, nowMs) => {
    const items = state.items || {};
    if (!done || done.entry.bestEffort || done.entry.runId !== state.lastRunStart) return items;
    const cur = items[done.entry.key];
    if (!cur) return items;
    if (done.ok) return { ...items, [done.entry.key]: { ...cur, reason: done.action } };
    const prev = { ...cur, attempts: Math.max(0, (cur.attempts || 1) - 1) };
    let rec = A.recordResult(prev, { ok: false, reason: "save_failed", nowMs, policy: A.policyAt(nowMs, state.runWindow) });
    rec = A.limitRetryToWindow(rec, nowMs, state.runWindow);   // no retries once the run window is closed (or stopped)
    return { ...items, [done.entry.key]: { ...rec, checkin: cur.checkin } };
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
        return { ok: true, action: payload.sold_out === "YES" ? "sold_out" : payload.action === "saveReviews" ? "saved" : (out.action || "saved") };
      }, opts);
    } catch (e) {
      // transient: network / 5xx / 429 that outlasted the quick retries (worth trying again later)
      return { ok: false, reason: "save_failed", transient: !!(e && e.transient) };
    }
  };

  /** Comp sets ({competitors, rules}) from the sheet. */
  // ---------------------------------------------------------------------------
  // Once a day: what is already saved for tonight is not loaded again. Before a run the extension
  // reads tonight's rows from the sheet and leaves those pages out.
  // ---------------------------------------------------------------------------
  /** Rows of an Apps Script read action (out.data must be an array). */
  A.fetchRows = async (fetchFn, url, token, action, params = {}, opts = {}) => {
    const u = new URL(url);
    u.searchParams.set("action", action);
    u.searchParams.set("token", token);
    for (const [k, v] of Object.entries(params)) if (v != null && v !== "") u.searchParams.set(k, String(v));
    return A.withRetries(async () => {
      let res;
      try { res = await A.fetchWithTimeout(fetchFn, u.toString(), { redirect: "follow" }, opts.timeoutMs); }
      catch (e) { throw transient(action + " network: " + (e && e.message)); }
      if (res.status >= 500 || res.status === 429) throw transient(action + " HTTP " + res.status);
      if (!res.ok) throw new Error(action + " HTTP " + res.status);
      let out;
      try { out = JSON.parse(await res.text()); } catch (e) { throw transient(action + ": bad JSON"); }
      if (Array.isArray(out)) return out;
      if (!out || !out.ok || !Array.isArray(out.data)) throw new Error(action + ": " + ((out && out.error) || "bad response"));
      return out.data;
    }, opts);
  };
  /** Competitor rows in Comp_Raw for one check-in night (Apps Script "compPricing"). */
  A.fetchCompPricing = (fetchFn, url, token, { checkin, site }, opts = {}) =>
    A.fetchRows(fetchFn, url, token, "compPricing", { from_date: checkin, to_date: checkin, site, limit: 2000 }, opts);
  /** Our price rows in Raw for one check-in night (Apps Script "pricing"). */
  A.fetchOwnPricing = (fetchFn, url, token, { checkin }, opts = {}) =>
    A.fetchRows(fetchFn, url, token, "pricing", { from_date: checkin, to_date: checkin, limit: 2000 }, opts);
  /** Latest rating per property and site (Apps Script "reviews"). */
  A.fetchRatings = (fetchFn, url, token, opts = {}) => A.fetchRows(fetchFn, url, token, "reviews", {}, opts);

  /** A row counts as saved when it has a price or says sold out ("no price found" does not). */
  const usableReading = (r) => String(r.sold_out || "").toUpperCase() === "YES" || (Number.isFinite(Number(r.final)) && Number(r.final) > 0);
  /** Keys ("<property>|<site>") of our pages already saved for `checkin`. */
  A.savedOwnKeys = (rows, checkin) => {
    const out = new Set();
    for (const r of rows || []) {
      if (!r || !r.property || !r.site || String(r.checkin || "").slice(0, 10) !== checkin) continue;
      if (usableReading(r)) out.add(A.itemKey(String(r.property).trim(), r.site));
    }
    return out;
  };
  /** Keys ("google|<property>") of Google stars saved on `day` (IST, YYYY-MM-DD). */
  A.savedGoogleKeys = (ratings, day) => {
    const out = new Set();
    for (const r of ratings || []) {
      if (!r || r.site !== A.GOOGLE_SITE || !r.property || r.rating == null || r.rating === "") continue;
      const at = Date.parse(r.updated_at);
      if (Number.isFinite(at) && A.istStayDates(at).checkin === day) out.add(A.googleKey(String(r.property).trim()));
    }
    return out;
  };
  /**
   * Keys ("comp|<comp_id>|<site>") of competitors with a usable reading for `checkin`: a price or
   * "sold out". A row without either (no price found) does not count, so it is tried again.
   */
  A.savedCompKeys = (rows, checkin) => {
    const out = new Set();
    for (const r of rows || []) {
      if (!r || !r.comp_id || !r.site || String(r.checkin || "").slice(0, 10) !== checkin) continue;
      if (usableReading(r)) out.add(A.compKey(r.comp_id, r.site));
    }
    return out;
  };
  // ---------------------------------------------------------------------------
  // Goibibo for our properties: read once a week per property. In our readings (3-12 Dec 2026)
  // Goibibo and MakeMyTrip sold out together on 98-100% of nights, and Goibibo's price was within
  // 0.88-1.23x of MakeMyTrip's on 80% of nights. On the other days the dashboard shows Goibibo as
  // a range from tonight's MakeMyTrip price (or "sold out per MakeMyTrip"), marked as an estimate.
  // Each property has its own weekday, so about 2 Goibibo pages are read a day, not 15 at once.
  // ---------------------------------------------------------------------------
  A.GOIBIBO_EVERY_DAYS = 7;
  /** Day number of a YYYY-MM-DD date (days since 1970-01-01). */
  A.dayNumber = (iso) => Math.floor(Date.parse(String(iso).slice(0, 10) + "T00:00:00Z") / 86400000);
  /** YYYY-MM-DD `n` days after `iso`. */
  A.addDaysIso = (iso, n) => new Date((A.dayNumber(iso) + n) * 86400000).toISOString().slice(0, 10);
  /** Weekly Goibibo day (0-6) per property: in name order, spread evenly (15 properties: 2-3 a day). */
  A.goibiboSlots = (properties) => {
    const names = [...new Set((properties || []).map((p) => String(p || "").trim()).filter(Boolean))].sort();
    return new Map(names.map((n, i) => [n, i % A.GOIBIBO_EVERY_DAYS]));
  };
  /**
   * Properties whose Goibibo page is read tonight: its weekly day, no usable Goibibo reading in the
   * last 7 nights, or no MakeMyTrip page to estimate from. `items` are the run's pages before any
   * skipping; `rows` our Goibibo rows for the last 7 nights (Apps Script "pricing").
   */
  A.goibiboDue = (items, rows, checkin) => {
    const oldest = A.addDaysIso(checkin, -(A.GOIBIBO_EVERY_DAYS - 1));
    const recent = new Set();
    for (const r of rows || []) {
      const day = String((r && r.checkin) || "").slice(0, 10);
      if (!r || r.site !== "goibibo" || !r.property || day < oldest || day > checkin || !usableReading(r)) continue;
      recent.add(String(r.property).trim());
    }
    const withMmt = new Set((items || []).filter((it) => it.kind !== "comp" && it.site === "makemytrip").map((it) => it.property));
    const today = ((A.dayNumber(checkin) % A.GOIBIBO_EVERY_DAYS) + A.GOIBIBO_EVERY_DAYS) % A.GOIBIBO_EVERY_DAYS;
    const gi = (items || []).filter((it) => it.kind !== "comp" && it.site === "goibibo");
    const slots = A.goibiboSlots(gi.map((it) => it.property));
    const due = new Set();
    for (const it of gi) {
      if (!recent.has(it.property) || !withMmt.has(it.property) || slots.get(String(it.property).trim()) === today) due.add(it.property);
    }
    return due;
  };
  /**
   * Run order: our Housr pages, our MakeMyTrip pages, competitors (MakeMyTrip), then our Goibibo
   * pages last: Goibibo is the one site the dashboard can estimate (from MakeMyTrip), so it never
   * holds up anything else. Stable within each group.
   */
  A.orderForRun = (work) => {
    const rank = (it) => (it.kind === "comp" ? 2 : it.site === "housr" ? 0 : it.site === "makemytrip" ? 1 : it.site === "goibibo" ? 3 : 4);
    return (work || []).map((it, i) => [rank(it), i, it]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  };
  /**
   * After a Goibibo block: the run's remaining Goibibo pages that the dashboard can estimate (the
   * property also has a MakeMyTrip page in this run) are dropped; it shows them as a range from
   * MakeMyTrip, or sold out per MakeMyTrip. A Goibibo-only property keeps waiting and retrying as
   * before, and MakeMyTrip pages are not touched.
   */
  A.GOIBIBO_DROPPED = "goibibo_estimated";
  A.dropGoibibo = (queue, items) => {
    const all = items || {};
    const estimable = (v) => v && v.site === "goibibo" && v.kind !== "comp" && !!all[A.itemKey(v.property, "makemytrip")];
    const next = { ...all };
    for (const [k, v] of Object.entries(next)) {
      if (estimable(v) && (v.status === "pending" || v.status === "retry")) next[k] = { ...v, status: "failed", reason: A.GOIBIBO_DROPPED, retryAt: null };
    }
    return { queue: (queue || []).filter((it) => !estimable(all[it.key] || it)), items: next };
  };

  /** Our Goibibo rows for the 7 nights up to `checkin`. */
  A.fetchOwnGoibibo = (fetchFn, url, token, { checkin }, opts = {}) =>
    A.fetchRows(fetchFn, url, token, "pricing", { from_date: A.addDaysIso(checkin, -(A.GOIBIBO_EVERY_DAYS - 1)), to_date: checkin, site: "goibibo", limit: 2000 }, opts);

  /**
   * Which pages of `work` are already saved for tonight, given what the sheet holds.
   * Returns the pages to load and how many were left out, per kind.
   */
  A.skipSaved = (work, saved) => {
    const skipped = { own: 0, comp: 0, google: 0 };
    const keep = [];
    for (const it of work || []) {
      const kind = it.kind === "comp" ? "comp" : it.site === A.GOOGLE_SITE ? "google" : "own";
      if (saved[kind] && saved[kind].has(it.key)) skipped[kind]++;
      else keep.push(it);
    }
    return { work: keep, skipped };
  };

  A.fetchCompSets = async (fetchFn, url, token, opts = {}) => {
    const u = new URL(url);
    u.searchParams.set("action", "compSets");
    u.searchParams.set("token", token);
    return A.withRetries(async () => {
      let res;
      try { res = await A.fetchWithTimeout(fetchFn, u.toString(), { redirect: "follow" }, opts.timeoutMs); }
      catch (e) { throw transient("compSets network: " + (e && e.message)); }
      if (res.status >= 500 || res.status === 429) throw transient("compSets HTTP " + res.status);
      if (!res.ok) throw new Error("compSets HTTP " + res.status);
      let out;
      try { out = JSON.parse(await res.text()); } catch (e) { throw transient("compSets: bad JSON"); }
      if (!out || !out.ok || !out.data || !Array.isArray(out.data.competitors)) throw new Error("compSets: " + ((out && out.error) || "bad response"));
      return { competitors: out.data.competitors, rules: Array.isArray(out.data.rules) ? out.data.rules : [] };
    }, opts);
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

  if (typeof module !== "undefined" && module.exports) module.exports = A; else root.AutoCore = A;
})(typeof self !== "undefined" ? self : this);
