// Whole runs with a fake browser, a fake Apps Script and a fake clock: no network, no Camoufox.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { A, Sched, Parse } = require("../src/core.js");
const { prepareRun, drain, summary } = require("../src/run.js");

const IST = 330 * 60000;
const START = Date.UTC(2026, 11, 14, 9, 0) - IST;   // 14 Dec 2026, 09:00 IST
const PAD = "\n" + "x".repeat(300);
const PAGES = {
  housr: "Standard\nAccommodation Only\n₹1,100.00\nTotal for 1 Room\n•\n1 Night\n+ ₹55.00 Taxes & fees\nTotal for stay\n₹1,155.00\nincl. taxes & fees\nSelect Room" + PAD,
  makemytrip: (name) => `Hotels In Pune\n${name}\nDeluxe Room\n₹ 3,200Per Night:\n\n₹ 1,588\n+ ₹ 192 taxes & fees\nBOOK THIS NOW\n3.5\nVery Good(765 ratings)` + PAD,
  goibibo: (name) => `${name}\n\n1,762\n\n+\n\n232 taxes & fees\n\nPer Night\n\nVIEW 6 ROOM OPTIONS` + PAD,
  captcha: "Please verify you are a human. Press & Hold to confirm." + PAD
};

const PROPS = [
  { property_name: "Housr Wakad", city: "Pune", is_active: true,
    housr_url: "https://letsbook.me/booking/housrwakad/billing/",
    makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=1",
    goibibo_url: "https://www.goibibo.com/hotels/housr-wakad-hotel-in-pune-1/" },
  { property_name: "Housr Q City", city: "Hyderabad", is_active: true,
    housr_url: "https://letsbook.me/booking/housrqcity/billing/",
    makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=2" },
  { property_name: "Old Place", city: "Pune", is_active: false, makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=9" }
];
const COMPS = {
  competitors: [{ comp_id: "C1", comp_set_id: "S1", competitor: "Treebo Rivera", city: "Pune", is_active: true,
    makemytrip_url: "https://www.makemytrip.com/hotels/hotel-details/?hotelId=77", goibibo_url: "https://www.goibibo.com/hotels/treebo-77/" }],
  rules: [{ housr_property: "Housr Wakad", comp_set_id: "S1" }]
};

const jsonRes = (obj, status = 200) => ({ status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(obj) });

function harness({ behaviour = () => "ok", savedOwn = [], stopAfter = Infinity, dryRun = false, pageMs = 10000 } = {}) {
  let now = START;
  const posts = [];
  const opened = [];
  let pages = 0;
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (init.method === "POST") {
      const body = JSON.parse(init.body);
      posts.push(body);
      return jsonRes({ ok: true, action: "inserted" });
    }
    const action = u.searchParams.get("action");
    if (action === "properties") return jsonRes({ ok: true, data: PROPS });
    if (action === "compSets") return jsonRes({ ok: true, data: COMPS });
    if (action === "pricing") return jsonRes({ ok: true, data: savedOwn });
    if (action === "compPricing" || action === "reviews") return jsonRes({ ok: true, data: [] });
    return jsonRes({ ok: false, error: "unknown" }, 400);
  };
  const openAndExtract = async (url, site) => {
    pages++;
    now += pageMs;
    const u = new URL(url);
    opened.push({ at: now - pageMs, site, url });
    const b = behaviour(site, u, now);
    if (b === "captcha") return { title: "Verify", h1: "", text: PAGES.captcha, url };
    if (site === "google") {
      const q = u.searchParams.get("query") || "";
      return { title: q, h1: "", text: "Google Maps" + PAD, url, google: { list: false, name: q.replace(/ (Pune|Hyderabad)$/, ""), stars: "4.1 stars", reviews: "120 reviews", address: q.includes("Wakad") ? "Wakad, Pune" : "Q City, Hyderabad", website: "" } };
    }
    const name = /hotelId=77|treebo/.test(url) ? "Treebo Rivera" : /hotelId=2/.test(url) ? "Housr Q City" : "Housr Wakad";
    const text = site === "housr" ? PAGES.housr : PAGES[site](name);
    return { title: name + " | " + site, h1: name, text, url };
  };
  const events = [];
  const deps = {
    A, Sched, Parse, fetch, url: "https://script.google.com/macros/s/X/exec", token: "T",
    openAndExtract, now: () => now, sleep: async (ms) => { now += Math.max(0, ms); },
    log: (e) => events.push(e), dryRun, shouldStop: () => pages >= stopAfter
  };
  return { deps, posts, opened, events, nowRef: () => now };
}

test("a full run loads our pages, the comp set and Goibibo last, and saves every row", async () => {
  const h = harness();
  const prep = await prepareRun(h.deps, { scope: "all", noSkip: false });
  assert.equal(prep.ok, true);
  const s = await drain(h.deps, prep.state);
  // Wakad Goibibo is due (no reading in the last 7 nights); the inactive property is never loaded.
  // letsbook.me has its own lane, so it fills the MakeMyTrip rests; in the MakeMyTrip/Goibibo lane
  // our pages come first, then the competitor, then our Goibibo page.
  assert.equal(h.opened.filter((o) => o.site === "housr").length, 2);
  const ota = h.opened.filter((o) => o.site !== "housr").map((o) => (/hotelId=77/.test(o.url) ? "comp" : o.site));
  assert.deepEqual(ota, ["makemytrip", "makemytrip", "comp", "goibibo"]);
  assert.ok(!h.opened.some((o) => /hotelId=9/.test(o.url)));
  assert.ok(h.opened.some((o) => /hotelId=77/.test(o.url)), "competitor read on MakeMyTrip");
  assert.ok(!h.opened.some((o) => /treebo-77/.test(o.url)), "competitors are not read on Goibibo");
  const own = h.posts.filter((p) => !p.action);
  const comp = h.posts.filter((p) => p.action === "saveCompPrice");
  assert.equal(own.length, 5);
  assert.equal(comp.length, 1);
  assert.equal(comp[0].final, 1780);
  assert.equal(comp[0].rating, 3.5);
  const wakadMmt = own.find((p) => p.property === "Housr Wakad" && p.site === "makemytrip");
  assert.deepEqual([wakadMmt.after_discount, wakadMmt.taxes, wakadMmt.final, wakadMmt.sold_out], [1588, 192, 1780, "NO"]);
  assert.equal(wakadMmt.checkin, "2026-12-14");
  assert.equal(wakadMmt.capture_id, `${START}|Housr Wakad|makemytrip|2026-12-14`);
  assert.ok(h.posts.some((p) => p.action === "saveReviews" && p.site === "makemytrip"), "MakeMyTrip rating saved best-effort");
  const housr = own.find((p) => p.site === "housr");
  assert.equal(housr.final, 1155);
  assert.equal(s.outbox.length, 0);
  const sum = summary(A, s);
  assert.equal(sum.saved, 6);
  assert.equal(sum.failed, 0);
  assert.ok(s.lastOtaPageAt > START);
});

test("MakeMyTrip/Goibibo pages start at least the run's gap apart (shared lane)", async () => {
  const h = harness();
  const prep = await prepareRun(h.deps, { scope: "all" });
  await drain(h.deps, prep.state);
  const ota = h.opened.filter((o) => o.site === "makemytrip" || o.site === "goibibo");
  for (let i = 1; i < ota.length; i++) assert.ok(ota[i].at - ota[i - 1].at >= A.FAST_POLICY.gapMinMs, `gap ${i}: ${ota[i].at - ota[i - 1].at}`);
});

test("pages already saved for tonight are not loaded again", async () => {
  const h = harness({ savedOwn: [{ property: "Housr Wakad", site: "makemytrip", checkin: "2026-12-14", final: 1780, sold_out: "NO" }] });
  const prep = await prepareRun(h.deps, { scope: "own" });
  assert.equal(prep.state.skippedSaved.own, 1);
  await drain(h.deps, prep.state);
  assert.ok(!h.opened.some((o) => /hotelId=1$/.test(o.url.split("&")[0]) && o.site === "makemytrip"));
  assert.ok(!h.opened.some((o) => /hotelId=77/.test(o.url)), "scope own: no competitors");
});

test("--no-skip loads saved pages anyway", async () => {
  const h = harness({ savedOwn: [{ property: "Housr Wakad", site: "makemytrip", checkin: "2026-12-14", final: 1780, sold_out: "NO" }] });
  const prep = await prepareRun(h.deps, { scope: "own", noSkip: true });
  assert.equal(prep.state.queue.filter((q) => q.site === "makemytrip").length, 2);
});

test("a MakeMyTrip captcha pauses MakeMyTrip + Goibibo, the page is retried later and saved", async () => {
  let blocked = 0;
  const h = harness({ behaviour: (site) => (site === "makemytrip" && blocked++ === 0 ? "captcha" : "ok") });
  const prep = await prepareRun(h.deps, { scope: "own" });
  const s = await drain(h.deps, prep.state);
  const first = h.opened.findIndex((o) => o.site === "makemytrip");
  const nextOta = h.opened.slice(first + 1).find((o) => o.site === "makemytrip" || o.site === "goibibo");
  assert.ok(nextOta.at - h.opened[first].at >= 30 * 60000, "30 min pause after the block");
  assert.equal(s.runMode, "safe", "a blocked fast run finishes at the safe pace");
  assert.equal(summary(A, s).failed, 0);
  assert.ok(h.events.some((e) => e.type === "error" && /site paused 30 min/.test(e.where)));
});

test("three blocks stop MakeMyTrip + Goibibo for the run; our letsbook.me prices are still saved", async () => {
  const h = harness({ behaviour: (site) => (site === "makemytrip" || site === "goibibo" ? "captcha" : "ok") });
  const prep = await prepareRun(h.deps, { scope: "all" });
  const s = await drain(h.deps, prep.state);
  assert.equal(h.opened.filter((o) => o.site !== "housr").length, 3);
  assert.equal(h.posts.filter((p) => p.site === "housr").length, 2);
  assert.ok(Object.values(s.items).some((v) => v.reason === "site_blocked"));
});

test("dry run: pages are read, nothing is posted", async () => {
  const h = harness({ dryRun: true });
  const prep = await prepareRun(h.deps, { scope: "own", limit: 2 });
  const s = await drain(h.deps, prep.state);
  assert.equal(h.opened.length, 2);
  assert.equal(h.posts.length, 0);
  assert.ok(h.events.some((e) => e.type === "dry_row"));
  assert.equal(summary(A, s).saved, 2);
});

test("stop (Ctrl+C): the rest is skipped, captured rows are still saved", async () => {
  const h = harness({ stopAfter: 1 });
  const prep = await prepareRun(h.deps, { scope: "all" });
  const s = await drain(h.deps, prep.state);
  assert.equal(h.opened.length, 1);
  assert.ok(h.posts.length >= 1);
  assert.ok(h.posts.every((p) => p.property === h.posts[0].property && p.site === h.posts[0].site), "only the page read before the stop");
  assert.equal(s.stopped, true);
  assert.ok(summary(A, s).skipped > 0);
});

test("scope everything adds the Google stars of each active property", async () => {
  const h = harness();
  const prep = await prepareRun(h.deps, { scope: "everything" });
  const s = await drain(h.deps, prep.state);
  const g = h.posts.filter((p) => p.action === "saveReviews" && p.site === "google");
  assert.deepEqual(g.map((p) => p.property).sort(), ["Housr Q City", "Housr Wakad"]);
  assert.equal(g[0].rating, 4.1);
  assert.equal(summary(A, s).failed, 0);
});

test("--sites and --checkin: only letsbook.me, for another night", async () => {
  const h = harness();
  const prep = await prepareRun(h.deps, { scope: "own", sites: ["housr"], checkin: "2026-12-20" });
  await drain(h.deps, prep.state);
  assert.deepEqual([...new Set(h.opened.map((o) => o.site))], ["housr"]);
  assert.ok(h.opened.every((o) => o.url.includes("checkin=2026-12-20") && o.url.includes("checkout=2026-12-21")));
  assert.ok(h.posts.every((p) => p.checkin === "2026-12-20"));
});

test("missing settings fail before any page", async () => {
  const h = harness();
  const prep = await prepareRun({ ...h.deps, token: "" }, { scope: "all" });
  assert.equal(prep.ok, false);
  assert.match(prep.error, /settings_missing/);
});

test("--no-skip: each page carries the sheet's reading for the same night, to compare", async () => {
  const { matchesSheet, describeSheet } = require("../src/report.js");
  const h = harness({ savedOwn: [{ property: "Housr Wakad", site: "makemytrip", checkin: "2026-12-14", after_discount: 1588, taxes: 192, final: 1780, sold_out: "NO" },
    { property: "Housr Q City", site: "makemytrip", checkin: "2026-12-14", final: 2100, sold_out: "NO" }] });
  const prep = await prepareRun(h.deps, { scope: "own", noSkip: true, sites: ["makemytrip"] });
  await drain(h.deps, prep.state);
  const done = h.events.filter((e) => e.type === "page_done");
  const wakad = done.find((e) => e.item.property === "Housr Wakad");
  const qcity = done.find((e) => e.item.property === "Housr Q City");
  assert.equal(describeSheet(wakad.sheet), "₹1,588 + ₹192 = ₹1,780");
  assert.equal(matchesSheet(wakad.result.saves[0].payload, wakad.sheet), true);
  assert.equal(matchesSheet(qcity.result.saves[0].payload, qcity.sheet), false, "₹1,780 read vs ₹2,100 in the sheet");
  assert.equal(matchesSheet({ sold_out: "YES" }, { sold_out: "YES", final: "" }), true);
});
