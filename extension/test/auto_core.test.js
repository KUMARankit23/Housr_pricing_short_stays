// Run: node --test extension/test/
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const A = require(path.join(__dirname, "..", "auto_core.js"));
const Parse = require(path.join(__dirname, "..", "parse.js"));

const FILLER = "\nRoom details, amenities, house rules and the cancellation policy for this stay are listed below. ".repeat(4);
const MMT_REVIEW = "Price Breakup\nBase Price\n1 Room x 1 Night\n₹ 3,000\nDiscount by Property\n- ₹ 500\nPrice after Discount\n₹ 2,500\nTaxes & Fees\nHotel GST\n₹ 300\nTotal Amount to be paid\n₹ 2,800" + FILLER;
const DATES = { checkin: "2026-12-08", checkout: "2026-12-09" };
const ITEM = { key: "Housr Wakad|makemytrip", property: "Housr Wakad", city: "Pune", site: "makemytrip",
  url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=123&city=CTPUNE" };

// ---------------- dates ----------------
test("IST one-night dates roll over at IST midnight, not UTC midnight", () => {
  assert.deepEqual(A.istStayDates(Date.parse("2026-12-08T18:29:00Z")), { checkin: "2026-12-08", checkout: "2026-12-09" }); // 23:59 IST
  assert.deepEqual(A.istStayDates(Date.parse("2026-12-08T18:30:00Z")), { checkin: "2026-12-09", checkout: "2026-12-10" }); // 00:00 IST
  assert.deepEqual(A.istStayDates(Date.parse("2026-12-07T20:00:00Z")), { checkin: "2026-12-08", checkout: "2026-12-09" }); // 01:30 IST
});

test("IST dates handle month, year and leap-day boundaries", () => {
  assert.deepEqual(A.istStayDates(Date.parse("2026-12-31T10:00:00Z")), { checkin: "2026-12-31", checkout: "2027-01-01" });
  assert.deepEqual(A.istStayDates(Date.parse("2028-02-28T10:00:00Z")), { checkin: "2028-02-28", checkout: "2028-02-29" });
  assert.deepEqual(A.istStayDates(Date.parse("2027-02-28T10:00:00Z")), { checkin: "2027-02-28", checkout: "2027-03-01" });
});

test("formatDate supports each site format", () => {
  assert.equal(A.formatDate("2026-12-08", "MMDDYYYY"), "12082026");
  assert.equal(A.formatDate("2026-12-08", "YYYYMMDD"), "20261208");
  assert.equal(A.formatDate("2026-12-08", "YYYY-MM-DD"), "2026-12-08");
  assert.equal(A.formatDate("2026-12-08", "DD-MM-YYYY"), "08-12-2026");
  assert.throws(() => A.formatDate("2026-12-08", "nope"));
});

// ---------------- URLs ----------------
test("MakeMyTrip URL uses checkin/checkout in MMDDYYYY and replaces stale dates", () => {
  const u = new URL(A.buildSiteUrl(ITEM.url + "&checkin=01012026&checkout=01022026&roomStayQualifier=2e0e", "makemytrip", DATES));
  assert.equal(u.searchParams.get("checkin"), "12082026");
  assert.equal(u.searchParams.get("checkout"), "12092026");
  assert.equal(u.searchParams.get("hotelId"), "123");
  assert.equal(u.searchParams.get("roomStayQualifier"), "2e0e");
  assert.equal(u.searchParams.getAll("checkin").length, 1);
});

test("Goibibo URL uses YYYYMMDD and adds the site's default roomString only if absent", () => {
  const base = "https://www.goibibo.com/hotels/some-hotel-in-pune-123/";
  let u = new URL(A.buildSiteUrl(base, "goibibo", DATES));
  assert.equal(u.searchParams.get("checkin"), "20261208");
  assert.equal(u.searchParams.get("checkout"), "20261209");
  assert.equal(u.searchParams.get("roomString"), "1-2-0");
  u = new URL(A.buildSiteUrl(base + "?roomString=1-1-0", "goibibo", DATES));
  assert.equal(u.searchParams.get("roomString"), "1-1-0");
});

test("Housr URL uses the confirmed letsbook.me format and removes other date spellings", () => {
  const u = new URL(A.buildSiteUrl("https://live.ipms247.com/booking/book-rooms-x?arrival=2026-01-01&check_in=x", "housr", DATES));
  assert.equal(A.HOUSR_DATE_FORMAT.confirmed, true);
  assert.equal(u.searchParams.get("adults"), "1");
  assert.equal(u.searchParams.get("children"), "0");
  assert.equal(u.searchParams.get(A.HOUSR_DATE_FORMAT.checkin), "2026-12-08");
  assert.equal(u.searchParams.get(A.HOUSR_DATE_FORMAT.checkout), "2026-12-09");
  assert.equal(u.searchParams.get("arrival"), null);
  assert.equal(u.searchParams.get("check_in"), null);
});

test("every site's built URL round-trips through parse.js parseDates", () => {
  for (const site of A.SITES) {
    const base = { housr: "https://live.ipms247.com/booking/x", makemytrip: ITEM.url, goibibo: "https://www.goibibo.com/hotels/h-1/" }[site];
    assert.deepEqual(Parse.parseDates(A.buildSiteUrl(base, site, DATES)), DATES, site);
  }
});

test("buildSiteUrl rejects garbage and unknown sites", () => {
  assert.throws(() => A.buildSiteUrl("not a url", "goibibo", DATES));
  assert.throws(() => A.buildSiteUrl("https://x.com/", "booking", DATES));
});

test("final URL date verification", () => {
  const ok = A.buildSiteUrl(ITEM.url, "makemytrip", DATES);
  assert.equal(A.verifyFinalUrlDates(ok, DATES, Parse.parseDates), null);
  assert.equal(A.verifyFinalUrlDates(ITEM.url + "&checkin=12132026&checkout=12142026", DATES, Parse.parseDates), "date_mismatch");
  assert.equal(A.verifyFinalUrlDates(ITEM.url, DATES, Parse.parseDates), "dates_unverified");
});

// ---------------- block detection ----------------
test("captcha / blocked / empty pages are detected; a normal page is not", () => {
  assert.equal(A.detectBlock("Just a moment...", "Please complete the CAPTCHA to continue" + FILLER), "captcha");
  assert.equal(A.detectBlock("", "Press & Hold to confirm you are a human" + FILLER), "captcha");
  assert.equal(A.detectBlock("Access Denied", "You don't have permission to access this server." + FILLER), "blocked");
  assert.equal(A.detectBlock("429", "Too Many Requests" + FILLER), "blocked");
  assert.equal(A.detectBlock("Hotel", "Loading..."), "empty_page");
  assert.equal(A.detectBlock("Review booking", MMT_REVIEW), null);
});

// ---------------- payload ----------------
const POPUP_PAYLOAD_KEYS = ["token", "site", "property", "checkin", "checkout", "plan", "coupon_name", "listed",
  "property_discount", "after_discount", "taxes", "coupon_amount", "final", "sold_out", "city", "computed_total",
  "mismatch", "logged_in"].sort();

test("payload has exactly the popup's fields and uses the scheduled dates", () => {
  const cap = A.buildCapture({ token: "T", item: ITEM, dates: DATES,
    frame: { title: "Review", text: MMT_REVIEW, url: ITEM.url + "&checkin=01012020" }, Parse });
  assert.equal(cap.ok, true);
  const p = cap.payload;
  assert.deepEqual(Object.keys(p).sort(), POPUP_PAYLOAD_KEYS);
  assert.equal(p.checkin, "2026-12-08");
  assert.equal(p.checkout, "2026-12-09");
  assert.equal(p.property, "Housr Wakad");
  assert.equal(p.city, "Pune");
  assert.equal(p.site, "makemytrip");
  assert.equal(p.listed, 3000);
  assert.equal(p.property_discount, 500);
  assert.equal(p.after_discount, 2500);
  assert.equal(p.taxes, 300);
  assert.equal(p.final, 2800);
  assert.equal(p.computed_total, 2800);
  assert.equal(p.mismatch, "NO");
  assert.equal(p.sold_out, "NO");
  assert.equal(p.logged_in, "yes/unknown");
  assert.equal(p.plan, "");
  assert.equal(p.coupon_name, "");
  assert.equal(p.coupon_amount, null);
});

test("no final price and not sold out -> no_price (never a guessed price)", () => {
  const cap = A.buildCapture({ token: "T", item: ITEM, dates: DATES, frame: { title: "Hotel", text: "Great hotel with a pool." + FILLER }, Parse });
  assert.deepEqual(cap, { ok: false, reason: "no_price" });
});

test("sold out page is saved as sold_out YES without a price (popup behaviour)", () => {
  const cap = A.buildCapture({ token: "T", item: ITEM, dates: DATES, frame: { title: "Hotel", text: "This property is SOLD OUT for your dates." + FILLER }, Parse });
  assert.equal(cap.ok, true);
  assert.equal(cap.payload.sold_out, "YES");
  assert.equal(cap.payload.final, null);
  assert.equal(cap.payload.mismatch, "");
});

test("a captcha page never yields a payload even if it contains a price-like string", () => {
  const cap = A.buildCapture({ token: "T", item: ITEM, dates: DATES, frame: { title: "Verify", text: "Are you a robot? " + MMT_REVIEW }, Parse });
  assert.equal(cap.ok, false); assert.equal(cap.reason, "captcha");
  assert.match(cap.evidence, /title "Verify"/, "the error log says what the block page showed");
});

test("mismatching breakup is flagged like the popup does", () => {
  const text = MMT_REVIEW.replace("₹ 2,800", "₹ 2,950");
  const cap = A.buildCapture({ token: "T", item: ITEM, dates: DATES, frame: { title: "Review", text }, Parse });
  assert.equal(cap.payload.final, 2950);
  assert.equal(cap.payload.mismatch, "YES");
});

// ---------------- items ----------------
test("buildItems skips inactive properties, empty and invalid URLs", () => {
  const items = A.buildItems([
    { property_name: "A", city: "Pune", is_active: true, housr_url: "https://housrstays.com/a", makemytrip_url: "", goibibo_url: "https://www.goibibo.com/hotels/a/" },
    { property_name: "B", city: "Pune", is_active: false, housr_url: "https://housrstays.com/b", makemytrip_url: "https://www.makemytrip.com/b", goibibo_url: "" },
    { property_name: "C", city: "Goa", is_active: true, housr_url: "   ", makemytrip_url: "not a url", goibibo_url: "" }
  ]);
  assert.deepEqual(items.map((i) => i.key), ["A|housr", "A|goibibo"]);
  assert.equal(items[0].city, "Pune");
});

// ---------------- retries ----------------
test("failed item retries 20 min later, at most twice, then stays failed", () => {
  const t0 = 1_000_000;
  let s = { property: "A", city: "X", site: "goibibo", url: "u", attempts: 0 };
  s = A.recordResult(s, { ok: false, reason: "timeout", nowMs: t0 });
  assert.equal(s.status, "retry"); assert.equal(s.retryAt, t0 + 20 * 60000); assert.equal(s.attempts, 1);
  s = A.recordResult(s, { ok: false, reason: "captcha", nowMs: t0 + 20 * 60000 });
  assert.equal(s.status, "retry"); assert.equal(s.attempts, 2);
  s = A.recordResult(s, { ok: false, reason: "captcha", nowMs: t0 + 40 * 60000 });
  assert.equal(s.status, "failed"); assert.equal(s.retryAt, null); assert.equal(s.reason, "captcha"); assert.equal(s.attempts, 3);
});

test("a removed listing gets one retry, even when the run policy allows more", () => {
  const policy = { ...A.RUN_POLICY };
  assert.ok(policy.maxRetries > 1);
  let s = A.recordResult({ property: "C", site: "makemytrip", attempts: 0 }, { ok: false, reason: "listing_unavailable", nowMs: 0, policy });
  assert.equal(s.status, "retry");
  s = A.recordResult(s, { ok: false, reason: "listing_unavailable", nowMs: 1, policy });
  assert.equal(s.status, "failed"); assert.equal(s.retryAt, null); assert.equal(s.attempts, 2);
  // Other failures keep the full run policy.
  let t = A.recordResult({ property: "C", site: "makemytrip", attempts: 0 }, { ok: false, reason: "timeout", nowMs: 0, policy });
  t = A.recordResult(t, { ok: false, reason: "timeout", nowMs: 1, policy });
  assert.equal(t.status, "retry");
});

test("success on a retry clears the retry", () => {
  let s = A.recordResult({ property: "A", site: "housr", attempts: 0 }, { ok: false, reason: "no_price", nowMs: 0 });
  s = A.recordResult(s, { ok: true, action: "updated", nowMs: 1 });
  assert.equal(s.status, "ok"); assert.equal(s.retryAt, null); assert.equal(s.reason, "updated");
});

test("dueRetries only returns retry items whose time has come, oldest first; ok items are never re-fetched", () => {
  const items = {
    "A|housr": { property: "A", site: "housr", url: "u1", status: "retry", retryAt: 200 },
    "B|housr": { property: "B", site: "housr", url: "u2", status: "retry", retryAt: 100 },
    "C|housr": { property: "C", site: "housr", url: "u3", status: "retry", retryAt: 999 },
    "D|housr": { property: "D", site: "housr", url: "u4", status: "ok", retryAt: null },
    "E|housr": { property: "E", site: "housr", url: "u5", status: "failed", retryAt: null }
  };
  assert.deepEqual(A.dueRetries(items, 500).map((i) => i.key), ["B|housr", "A|housr"]);
  assert.equal(A.nextRetryAt(items), 100);
  assert.deepEqual(A.summarize(items), { saved: 1, failed: 1, retry: 3 });
});

test("stale lock after 3 min", () => {
  assert.equal(A.lockIsStale({ heartbeat: 1000 }, 1000 + 60000), false);
  assert.equal(A.lockIsStale({ heartbeat: 1000 }, 1000 + 4 * 60000), true);
  assert.equal(A.lockIsStale(null, 0), true);
});

// ---------------- end-to-end item processing with mocked fetch ----------------
function mockFetch(responder) {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts }); return responder(url, opts); };
  fn.calls = calls;
  return fn;
}
const okRes = (obj, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(obj) });
const MOCK_POST_URL = "https://mock.invalid/exec";   // never the real Apps Script URL

test("processItem: opens the dated URL, posts once with explicit schedule dates", async () => {
  const fetch = mockFetch(() => okRes({ ok: true, action: "added" }));
  let opened;
  const res = await A.processItem(ITEM, {
    Parse, dates: DATES, token: "T", postUrl: MOCK_POST_URL, fetch,
    openAndExtract: async (url) => { opened = url; return { title: "Review", text: MMT_REVIEW, url }; }
  });
  assert.deepEqual(res, { ok: true, action: "added" });
  assert.match(opened, /checkin=12082026/);
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].url, MOCK_POST_URL);
  assert.equal(fetch.calls[0].opts.method, "POST");
  const body = JSON.parse(fetch.calls[0].opts.body);
  assert.equal(body.checkin, "2026-12-08"); assert.equal(body.checkout, "2026-12-09"); assert.equal(body.final, 2800); assert.equal(body.token, "T");
});

test("processItem: site dropped our dates -> date_mismatch, nothing posted", async () => {
  const fetch = mockFetch(() => okRes({ ok: true }));
  const res = await A.processItem(ITEM, {
    Parse, dates: DATES, token: "T", postUrl: MOCK_POST_URL, fetch,
    openAndExtract: async () => ({ title: "Review", text: MMT_REVIEW, url: ITEM.url + "&checkin=12202026&checkout=12212026" })
  });
  assert.deepEqual(res, { ok: false, reason: "date_mismatch" });
  assert.equal(fetch.calls.length, 0);
});

test("processItem: timeout, captcha and no-price never post", async () => {
  const fetch = mockFetch(() => okRes({ ok: true }));
  const base = { Parse, dates: DATES, token: "T", postUrl: MOCK_POST_URL, fetch };
  assert.deepEqual(await A.processItem(ITEM, { ...base, openAndExtract: async () => { throw Object.assign(new Error("t"), { reason: "timeout" }); } }), { ok: false, reason: "timeout" });
  assert.deepEqual(await A.processItem(ITEM, { ...base, openAndExtract: async (url) => ({ title: "Captcha", text: "captcha" + FILLER, url }) }).then(({ ok, reason }) => ({ ok, reason })), { ok: false, reason: "captcha" });
  assert.deepEqual(await A.processItem(ITEM, { ...base, openAndExtract: async (url) => ({ title: "Hotel", text: "nice" + FILLER, url }) }), { ok: false, reason: "no_price" });
  assert.deepEqual(await A.processItem({ ...ITEM, url: "garbage" }, { ...base, openAndExtract: async () => ({}) }), { ok: false, reason: "bad_url" });
  assert.equal(fetch.calls.length, 0);
});

test("processItem: sheet errors become save_failed", async () => {
  const run = (responder) => A.processItem(ITEM, { Parse, dates: DATES, token: "T", postUrl: MOCK_POST_URL, fetch: mockFetch(responder),
    openAndExtract: async (url) => ({ title: "Review", text: MMT_REVIEW, url }) });
  assert.deepEqual(await run(() => okRes({}, 500)), { ok: false, reason: "save_failed" });
  assert.deepEqual(await run(() => okRes({ ok: false, error: "bad token" })), { ok: false, reason: "save_failed" });
  assert.deepEqual(await run(() => ({ ok: true, status: 200, text: async () => "<html>login</html>" })), { ok: false, reason: "save_failed" });
  assert.deepEqual(await run(() => { throw new Error("network"); }), { ok: false, reason: "save_failed" });
});

test("fetchProperties calls ?action=properties&token=... and returns data", async () => {
  const fetch = mockFetch(() => okRes({ ok: true, data: [{ property_name: "A" }], total: 1 }));
  const data = await A.fetchProperties(fetch, MOCK_POST_URL, "T");
  assert.deepEqual(data, [{ property_name: "A" }]);
  const u = new URL(fetch.calls[0].url);
  assert.equal(u.searchParams.get("action"), "properties");
  assert.equal(u.searchParams.get("token"), "T");
  await assert.rejects(A.fetchProperties(mockFetch(() => okRes({ ok: false, error: "Invalid or missing token" })), MOCK_POST_URL, "x"));
});

// ---------------------------------------------------------------------------
// Manual runs: no schedule; a run's retries live in its window (3 h from Run now)
// ---------------------------------------------------------------------------
{
  const test = require('node:test');
  const assert = require('node:assert/strict');
  const A = require('../auto_core.js');
  const ist = (h, m = 0, day = 8) => Date.UTC(2026, 11, day, h, m) - 330 * 60000; // IST wall time -> UTC ms

  test('no schedule: the clock windows and scheduled-run helpers are gone', () => {
    for (const k of ['RUN_WINDOWS', 'nextWindowStart', 'shouldStartScheduledRun', 'MIN_MINUTES_LEFT_TO_START', 'FULL_RUN_MINUTES', 'fullRunDue', 'RUN_START_RETRY_MINUTES']) {
      assert.equal(A[k], undefined, k);
    }
  });

  test('run window: starts at Run now, lasts 4 h, at any hour of the day', () => {
    for (const [h, m, day] of [[18, 0, 8], [2, 0, 9], [10, 0, 8], [23, 30, 8]]) {
      const start = ist(h, m, day);
      const w = A.makeRunWindow(start);
      assert.deepEqual(w, { startMs: start, endMs: start + 240 * 60000, slot: `manual#${start}`, label: 'Manual run' });
      assert.equal(A.windowAt(start, w), w);
      assert.equal(A.windowAt(start + 240 * 60000 - 1, w), w);
      assert.equal(A.windowAt(start + 240 * 60000, w), null, 'closed after 4 h');
      assert.equal(A.windowAt(start - 1, w), null);
    }
    assert.equal(A.windowAt(ist(13, 0), null), null, 'no run: no window, whatever the time');
    assert.equal(A.windowAt(ist(10, 0), undefined), null);
    assert.equal(A.windowAt(ist(10, 0), { slot: 'x' }), null, 'malformed window');
  });

  test('policyAt: priority policy during a manual run, defaults outside it', () => {
    const w = A.makeRunWindow(ist(18, 0));
    const p = A.policyAt(ist(18, 5), w);
    assert.deepEqual({ ...p }, { retryDelayMinutes: 10, maxRetries: 6, gapMinMs: 40000, gapMaxMs: 60000, shared: true }, 'safe pace by default');
    const fast = A.policyAt(ist(18, 5), w, 'fast');
    assert.deepEqual([fast.gapMinMs, fast.gapMaxMs, fast.shared, fast.siteFactor.goibibo, fast.siteFactor.google], [30000, 45000, true, undefined, 0.6],
      'rested: a moderate pace, MakeMyTrip and Goibibo in one lane (the 12-25 s pace was blocked on 12 Dec 2026)');
    assert.ok(fast.gapMinMs < p.gapMinMs && fast.gapMaxMs < p.gapMaxMs, 'still quicker than the safe pace');
    const off = A.policyAt(ist(22, 0), w);
    assert.deepEqual([off.retryDelayMinutes, off.maxRetries, off.gapMinMs, off.gapMaxMs], [A.RETRY_DELAY_MINUTES, A.MAX_RETRIES, A.GAP_MIN_MS, A.GAP_MAX_MS], 'window closed');
    assert.deepEqual(A.policyAt(ist(13, 5)), A.policyAt(ist(13, 5), null), 'the clock alone gives no priority policy');
    assert.equal(A.policyAt(ist(13, 5)).maxRetries, A.MAX_RETRIES);
  });

  test('manual run at 6 PM: retries every 10 min up to 6 times', () => {
    const w = A.makeRunWindow(ist(18, 0));
    let rec = { property: 'P', city: 'C', site: 'goibibo', url: 'u', attempts: 0 };
    let t = ist(18, 5);
    for (let i = 0; i < 6; i++) {
      rec = A.limitRetryToWindow(A.recordResult(rec, { ok: false, reason: 'captcha', nowMs: t, policy: A.policyAt(t, w) }), t, w);
      assert.equal(rec.status, 'retry', `attempt ${i + 1} schedules a retry`);
      assert.equal(rec.retryAt, t + 10 * 60000);
      t = rec.retryAt;
    }
    rec = A.recordResult(rec, { ok: false, reason: 'captcha', nowMs: t, policy: A.policyAt(t, w) });
    assert.equal(rec.status, 'failed', 'gives up after 6 retries');
  });

  test('retries never run past the run window end (start + 4 h)', () => {
    const w = A.makeRunWindow(ist(18, 0));
    const t = ist(21, 55);
    const rec = A.limitRetryToWindow(A.recordResult({ attempts: 0 }, { ok: false, reason: 'no_price', nowMs: t, policy: A.policyAt(t, w) }), t, w);
    assert.equal(rec.status, 'failed');
    assert.match(rec.reason, /window closed/);
    const t2 = ist(21, 45);
    const ok = A.limitRetryToWindow(A.recordResult({ attempts: 0 }, { ok: false, reason: 'timeout', nowMs: t2, policy: A.policyAt(t2, w) }), t2, w);
    assert.equal(ok.status, 'retry', 'a retry at 21:55 is still inside the 18:00-22:00 window');
    const none = A.limitRetryToWindow(A.recordResult({ attempts: 0 }, { ok: false, reason: 'timeout', nowMs: t2, policy: A.policyAt(t2) }), t2, null);
    assert.equal(none.status, 'failed', 'no run window: no retries');
  });

  test('expireRetries / closeExpiredRun: retries end with the window; the queue of an interrupted run is dropped', () => {
    const w = A.makeRunWindow(ist(18, 0));
    const items = {
      a: { status: 'retry', retryAt: ist(21, 50), at: ist(21, 40), reason: 'captcha' },
      b: { status: 'ok' },
      q: { status: 'pending', reason: '' }
    };
    assert.equal(A.expireRetries(items, ist(20, 0), w), items, 'inside the window: unchanged');
    const out = A.expireRetries(items, ist(22, 0), w);
    assert.equal(out.a.status, 'failed'); assert.equal(out.a.reason, 'captcha (window closed)');
    assert.equal(out.b, items.b);
    const state = { queue: [{ key: 'q' }], items, runWindow: w };
    const open = A.closeExpiredRun(state, ist(19, 0));
    assert.equal(open.queue, state.queue); assert.equal(open.items, items);
    assert.equal(A.closeExpiredRun(state, ist(22, 0)).queue, state.queue, 'a run that loaded a page 20 min ago keeps its queue');
    const closed = A.closeExpiredRun(state, ist(22, 10));
    assert.deepEqual(closed.queue, [], 'no page for 30 min after the window: interrupted run, dropped');
    assert.equal(closed.items.q.status, 'failed'); assert.equal(closed.items.q.reason, 'window_closed');
    assert.equal(closed.items.a.status, 'failed');
    const legacy = A.closeExpiredRun({ queue: [], items: { x: { status: 'retry', retryAt: 5, at: 1 } } }, 10);
    assert.equal(legacy.items.x.status, 'failed', 'retries from an old version (no run window) are closed');
  });

  test('runWorkPending: only a run\'s queue, retries or unsaved rows keep the tick alive', () => {
    assert.equal(A.runWorkPending({}, 0), false);
    assert.equal(A.runWorkPending(null, 0), false);
    assert.equal(A.runWorkPending({ queue: [], outbox: [], items: { a: { status: 'ok' }, b: { status: 'failed' } } }, 0), false);
    assert.equal(A.runWorkPending({ queue: [{ key: 'a' }] }, 0), true);
    assert.equal(A.runWorkPending({ outbox: [{ id: 'x' }] }, 0), true);
    assert.equal(A.runWorkPending({ items: { a: { status: 'retry', retryAt: 5 } } }, 0), true);
  });
}

// ---------------------------------------------------------------------------
// Hotel-page prices (real page text captured 8 Dec 2026) and sold-out handling
// ---------------------------------------------------------------------------
{
  const test = require('node:test');
  const assert = require('node:assert/strict');
  const A = require('../auto_core.js');
  const Parse = require('../parse.js');

  test('letsbook.me booking page: cheapest room total incl. taxes', () => {
    const text = 'Accommodation Only\n₹1,100.00\nTotal for 1 Room\n•\n1 Night\n+ ₹55.00 Taxes & fees\nTotal for stay\n₹1,155.00\nincl. taxes\nSelect Room\nWith Breakfast\n₹1,200.00\nTotal for 1 Night\n+ ₹60.00 Taxes & fees\nTotal for stay ₹1,260.00 incl.\nSelect Room';
    const d = Parse.extract(text, 'housr');
    assert.equal(d.final, 1155); assert.equal(d.taxes, 55); assert.equal(d.listed, 1100);
  });

  test('MakeMyTrip hotel page: first offer, strike price as listed, final = price + taxes', () => {
    const text = 'Avasa Silver\n₹ 10,500Per Night:\n\n₹ 9,272\n+ ₹ 1,701 taxes & fees\nBOOK THIS NOW\nSimilar\n₹ 7,200\n₹ 3,857\n+ ₹ 590 taxes & fees';
    const d = Parse.extract(text, 'makemytrip');
    assert.deepEqual([d.listed, d.property_discount, d.after_discount, d.taxes, d.final], [10500, 1228, 9272, 1701, 10973]);
  });

  test('review page totals still win over offer blocks', () => {
    const d = Parse.extract('Base Price ₹ 1,500 Price after Discount ₹ 1,300 Taxes & Fees ₹ 156 Total Amount to be paid ₹ 1,456', 'makemytrip');
    assert.equal(d.final, 1456);
  });

  test('a page with a price is never marked sold out just because it says "not available" somewhere', () => {
    const frame = { title: 'Hotel', text: 'Deluxe room not available on these dates. '.repeat(3) + 'Standard\n₹ 2,000\n+ ₹ 240 taxes & fees\nBOOK NOW\n' + 'x'.repeat(200) };
    const cap = A.buildCapture({ token: 't', item: { site: 'makemytrip', property: 'P', city: 'C' }, dates: { checkin: '2026-12-08', checkout: '2026-12-09' }, frame, Parse });
    assert.equal(cap.ok, true);
    assert.equal(cap.payload.sold_out, 'NO');
    assert.equal(cap.payload.final, 2240);
  });

  test('housrstays.com brochure links fail fast as needs_booking_link and are not retried', async () => {
    const item = { site: 'housr', property: 'P', city: 'C', url: 'https://housrstays.com/corporate-stays-in-pune/X' };
    const r = await A.processItem(item, { Parse, dates: { checkin: '2026-12-08', checkout: '2026-12-09' }, openAndExtract: () => { throw new Error('must not open'); } });
    assert.equal(r.reason, 'needs_booking_link');
    const rec = A.recordResult({ attempts: 0 }, { ok: false, reason: r.reason, nowMs: 0 });
    assert.equal(rec.status, 'failed');
  });
}

// ---------------------------------------------------------------------------
// Resilience: time limits, retries, error log
// ---------------------------------------------------------------------------
{
  const test = require('node:test');
  const assert = require('node:assert/strict');
  const A = require('../auto_core.js');
  const noWait = { sleep: async () => {} };
  const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });

  test('a hung request is cut off by the time limit instead of freezing the run', async () => {
    const never = () => new Promise(() => {});
    await assert.rejects(A.fetchWithTimeout(never, 'https://x.invalid', {}, 50), /timed out/);
  });

  test('saving a price retries a network blip and then succeeds', async () => {
    let calls = 0;
    const flaky = async () => { calls++; if (calls < 3) throw new Error('ECONNRESET'); return ok({ ok: true, action: 'appended' }); };
    const r = await A.postCapture(flaky, 'https://x.invalid', { sold_out: 'NO' }, noWait);
    assert.equal(r.ok, true); assert.equal(calls, 3);
  });

  test('saving retries on 5xx but not on a real rejection', async () => {
    let calls = 0;
    const r1 = await A.postCapture(async () => { calls++; return { ok: false, status: 503, text: async () => '' }; }, 'u', {}, noWait);
    assert.equal(r1.reason, 'save_failed'); assert.equal(calls, 3);
    calls = 0;
    const r2 = await A.postCapture(async () => { calls++; return ok({ ok: false, error: 'bad token' }); }, 'u', {}, noWait);
    assert.equal(r2.reason, 'save_failed'); assert.equal(calls, 1, 'no pointless retries');
  });

  test('loading the property list survives two failures', async () => {
    let calls = 0;
    const data = await A.fetchProperties(async () => { calls++; if (calls < 3) throw new Error('offline'); return ok({ ok: true, data: [{ property_name: 'P' }] }); }, 'https://script.google.com/x', 't', noWait);
    assert.equal(data.length, 1); assert.equal(calls, 3);
  });

  test('loading the property list does not retry a wrong token', async () => {
    let calls = 0;
    await assert.rejects(A.fetchProperties(async () => { calls++; return ok({ ok: false, error: 'Invalid or missing token' }); }, 'https://script.google.com/x', 't', noWait), /token/);
    assert.equal(calls, 1);
  });

  test('error log keeps only the newest entries and never throws on odd input', () => {
    let log;
    for (let i = 0; i < 40; i++) log = A.appendError(log, 'w', new Error('e' + i), i);
    assert.equal(log.length, A.ERROR_LOG_SIZE);
    assert.equal(log.at(-1).message, 'e39');
    assert.doesNotThrow(() => A.appendError(null, undefined, undefined, 0));
  });
}

// Goibibo hotel page (real text, 8 Dec 2026): headline price has no ₹ sign.
{
  const test = require('node:test');
  const assert = require('node:assert/strict');
  const Parse = require('../parse.js');
  test('Goibibo hotel page: headline "1,762 + 232 taxes" with struck ₹4,762 from room options', () => {
    const g = 'Free Cancellation Till 01-Jan-2027 13:59\n\n1,762\n\n+\n\n232 taxes & fees\n\nPer Night\nGet ₹ 662 off.\n+ 2 more offers\n58 % off\n₹ 4,762\n1,762\n+ ₹ 232 taxes & fees\n\nPer Night\n\nSELECT ROOM\n';
    const d = Parse.extract(g, 'goibibo');
    assert.deepEqual([d.listed, d.after_discount, d.taxes, d.final], [4762, 1762, 232, 1994]);
  });
  test('Goibibo pattern never splits one number into two', () => {
    const d = Parse.extractOffer('Standard ₹ 2,000\n+ ₹ 240 taxes & fees\nPer Night\nSELECT ROOM', 'goibibo');
    assert.equal(d.final, 2240);
  });
}

test('filterScope: our properties, competitors, or both; unknown scope = everything', () => {
  const list = [{ key: 'a|housr', site: 'housr' }, { key: 'c|goibibo', site: 'goibibo', kind: 'comp' }, { key: 'a|makemytrip', site: 'makemytrip' }];
  assert.deepEqual(A.filterScope(list, 'own').map((i) => i.key), ['a|housr', 'a|makemytrip']);
  assert.deepEqual(A.filterScope(list, 'comps').map((i) => i.key), ['c|goibibo']);
  assert.equal(A.filterScope(list, 'all'), list);
  assert.equal(A.filterScope(list, undefined), list);
  assert.equal(A.normalizeScope('nonsense'), 'all');
});

test('rested sites: fast pace only 3 h after the last MakeMyTrip/Goibibo page', () => {
  const t = Date.UTC(2026, 11, 11, 8, 0);
  assert.equal(A.runModeAt(null, t), 'fast', 'never loaded');
  assert.equal(A.runModeAt(t - 3 * 3600000, t), 'fast');
  assert.equal(A.runModeAt(t - 2 * 3600000, t), 'safe', 'second run 2 h later (blocked live on 11 Dec)');
  assert.equal(A.restedAt(t), t + 3 * 3600000);
  // The last page is taken from the stored time or from the previous run's pages (state of older versions).
  assert.equal(A.lastOtaPage({ lastOtaPageAt: 5, items: { a: { site: 'goibibo', at: 9 }, b: { site: 'housr', at: 99 } } }), 9);
  assert.equal(A.lastOtaPage({ items: { b: { site: 'housr', at: 99 } } }), null);
});

// Google stars of our properties, from the Google Maps place page (examples seen live 11 Dec 2026).
test('google: one item per active property, a Maps search for "<property> <city>"', () => {
  const items = A.googleItems([
    { property_name: 'Housr Wakad', city: 'Pune', is_active: true },
    { property_name: 'HSR-1', city: 'Bangalore', is_active: true },
    { property_name: 'Vizag', city: 'Vizag', is_active: true },
    { property_name: 'Old', city: 'Pune', is_active: false }
  ]);
  assert.deepEqual(items.map((i) => [i.key, i.site, new URL(i.url).searchParams.get('query')]), [
    ['google|Housr Wakad', 'google', 'Housr Wakad Pune'],
    ['google|HSR-1', 'google', 'Housr HSR-1 Bangalore'],
    ['google|Vizag', 'google', 'Housr Vizag']
  ]);
  assert.ok(items.every((i) => i.url.startsWith('https://www.google.com/maps/search/?api=1&hl=en&query=')));
});

test('google: the place must be ours (name and address), never a neighbour', () => {
  const m = (p, c, name, address) => A.googlePlaceMatches(p, c, { name, address });
  assert.equal(m('Housr Wakad', 'Pune', 'Housr Co-living In Pune', 'Ground Floor Plot, 276, Wakad Rd, Wakad, Pimpri-Chinchwad, Maharashtra'), true, 'Google name differs, address says Wakad');
  assert.equal(m('HSR-1', 'Bangalore', 'Housr HSR 1', '1600, 20th Main Rd, HSR Layout, Bengaluru'), true);
  assert.equal(m('Housr 38 Kondapur', 'Hyderabad', 'Housr 38 Kondapur', 'Botanical Garden Rd, Kondapur, Telangana'), true);
  assert.equal(m('Housr Phase 1', 'Gurugram', 'Housr Phase 1', 'A-27/17, Sector 28, DLF Phase 1, Gurugram'), true);
  assert.equal(m('Housr 38 Kondapur', 'Hyderabad', 'Housr 50 Kondapur', 'Kondapur, Telangana'), false, 'another Housr number');
  assert.equal(m('Housr Wakad', 'Pune', 'Housr Co-living In Pune', 'Baner Rd, Baner, Pune'), false, 'another Housr in the city');
  assert.equal(m('Housr Wakad', 'Pune', 'Ginger Wakad', 'Wakad, Pune'), false, 'not a Housr place');
  assert.equal(A.googlePlaceMatches('Housr Wakad', 'Pune', { name: 'Co-living Wakad', address: 'Wakad', website: 'housr.in/pune' }), true, 'Housr website');
});

test('google: stars and review count from the labels', () => {
  assert.equal(A.parseGoogleStars('3.9 stars '), 3.9);
  assert.equal(A.parseGoogleStars('4,5 stars'), 4.5);
  assert.equal(A.parseGoogleStars(''), null);
  assert.equal(A.parseGoogleStars('9.1 stars'), null);
  assert.equal(A.parseGoogleCount('1,221 reviews'), 1221);
  assert.equal(A.parseGoogleCount(''), null);
});

test('google: a matching place saves only its stars (no reviews); anything else saves nothing', async () => {
  const item = A.googleItems([{ property_name: 'Housr Wakad', city: 'Pune', is_active: true }])[0];
  const deps = (frame) => ({ token: 'T', runId: 1, dates: DATES, openAndExtract: async () => frame });
  const place = { list: false, name: 'Housr Co-living In Pune', stars: '3.8 stars ', reviews: '602 reviews', address: 'Wakad Rd, Wakad, Pune', website: '' };
  const page = (g) => ({ title: 'Housr Co-living In Pune - Google Maps', text: 'Housr Co-living In Pune\n3.8\n' + 'x'.repeat(300), google: g });
  const ok = await A.captureItem(item, deps(page(place)));
  assert.equal(ok.ok, true);
  const p = ok.saves[0].payload;
  assert.deepEqual([p.action, p.site, p.property, p.city, p.rating, p.scale, p.ratings_count, p.reviews_count, p.reviews_json],
    ['saveReviews', 'google', 'Housr Wakad', 'Pune', 3.8, 5, 602, null, '[]']);
  assert.equal((await A.captureItem(item, deps(page({ ...place, address: 'Baner, Pune' })))).reason, 'wrong_place');
  assert.equal((await A.captureItem(item, deps(page({ ...place, stars: '' })))).reason, 'no_rating');
  assert.equal((await A.captureItem(item, deps(page({ ...place, list: true })))).reason, 'place_not_found');
  assert.equal((await A.captureItem(item, deps({ title: 'Sorry', text: 'Our systems have detected unusual traffic from your computer network.' }))).reason, 'captcha');
  assert.ok(A.NO_RETRY_REASONS.includes('wrong_place'), 'a wrong place is never retried');
});

test('google: a pinned property opens its own place page and saves when it is a Housr place', async () => {
  const [item] = A.googleItems([{ property_name: 'Housr 50 Sia Life', city: 'Hyderabad', is_active: true }]);
  assert.equal(item.url, 'https://www.google.com/maps/place/?hl=en&q=place_id:' + A.GOOGLE_PLACES['Housr 50 Sia Life']);
  const deps = (g) => ({ token: 'T', runId: 1, dates: DATES, openAndExtract: async () => ({ title: 'Housr Coliving - Google Maps', text: 'Housr Coliving\n4.4\n' + 'x'.repeat(300), google: g }) });
  const place = { list: false, name: 'Housr Coliving', stars: '4.4 stars ', reviews: '271 reviews', address: 'Plot no 151 & 152, Kondapur, Hyderabad', website: 'housr.in' };
  const ok = await A.captureItem(item, deps(place));
  assert.equal(ok.ok, true, 'Google name has no "50 Sia Life", but the place is pinned');
  assert.equal(ok.saves[0].payload.rating, 4.4);
  assert.equal((await A.captureItem(item, deps({ ...place, name: 'Sia Life Hospital', website: 'sialife.in' }))).reason, 'wrong_place', 'still must be a Housr place');
  assert.ok(A.googleItems([{ property_name: 'Housr Wakad', city: 'Pune', is_active: true }])[0].url.includes('/maps/search/'), 'others still search by name');
});
