// Competitor (comp set) collection. Run: node --test extension/test/
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const A = require(path.join(__dirname, "..", "auto_core.js"));
const Parse = require(path.join(__dirname, "..", "parse.js"));

const MMT = "https://www.makemytrip.com/hotels/hotel-details/?hotelId=";
const GI = "https://www.goibibo.com/hotels/x-hotel-in-gurgaon-";
const PROPS = [
  { property_name: "Housr 38 Medanta", city: "Gurugram", is_active: true, makemytrip_url: MMT + "1" },
  { property_name: "Housr 38 Kondapur", city: "Hyderabad", is_active: true, goibibo_url: GI + "2/" },
  { property_name: "Housr 50 Sia Life", city: "Hyderabad", is_active: true, goibibo_url: GI + "3/" }
];
const COMPS = {
  rules: [
    { comp_set_id: "GGN-5", housr_property: "Housr 38 Medanta" },
    { comp_set_id: "HYD-2", housr_property: "Housr 38 Kondapur" },
    { comp_set_id: "HYD-2", housr_property: "Housr 50 Sia Life" },
    { comp_set_id: "GGN-2", housr_property: "Housr Homes South City 1" }
  ],
  competitors: [
    { comp_id: "GGN-5-a", comp_set_id: "GGN-5", competitor: "A", city: "Gurugram", is_active: true, makemytrip_url: MMT + "10", goibibo_url: GI + "10/" },
    { comp_id: "GGN-5-b", comp_set_id: "GGN-5", competitor: "B", is_active: false, makemytrip_url: MMT + "11" },
    { comp_id: "GGN-5-c", comp_set_id: "GGN-5", competitor: "C", is_active: true },
    { comp_id: "HYD-2-d", comp_set_id: "HYD-2", competitor: "D", is_active: true, makemytrip_url: "https://www.makemytrip.global/hotels/d.html", goibibo_url: "http://www.goibibo.com/x" },
    { comp_id: "HYD-2-e", comp_set_id: "HYD-2", competitor: "E", is_active: true, goibibo_url: GI + "12/" },
    { comp_id: "GGN-2-f", comp_set_id: "GGN-2", competitor: "F", is_active: true, makemytrip_url: MMT + "13" }
  ]
};

test("our properties first, then competitors on MakeMyTrip only; shared sets once; links checked", () => {
  const keys = A.buildItems(PROPS, COMPS).map((i) => i.key);
  assert.deepEqual(keys, [
    // Every Housr page before any competitor: a block later in the run never costs our own prices.
    "Housr 38 Medanta|makemytrip", "Housr 38 Kondapur|goibibo", "Housr 50 Sia Life|goibibo",
    // Competitors: MakeMyTrip only (E has only a Goibibo link, so it is not loaded).
    "comp|GGN-5-a|makemytrip", "comp|GGN-2-f|makemytrip"
  ]);
  assert.deepEqual(A.compItems(COMPS.competitors[0]).map((i) => i.site), ["makemytrip", "goibibo"], "compItems itself still knows both links");
});

test("every comp set in every run (COMP_GROUPS = 1)", () => {
  assert.equal(A.COMP_GROUPS, 1);
  assert.deepEqual(A.compGroupSets(COMPS, 0), ["GGN-2", "GGN-5", "HYD-2"]);
  assert.deepEqual(A.pickCompGroup(COMPS, 0).competitors, COMPS.competitors.filter((c) => c.is_active !== false || c.comp_set_id));
  assert.equal(A.nextCompGroup(0, { a: { kind: "comp", status: "ok" } }), 0, "always the same (only) group");
});

test("rotation still works when COMP_GROUPS is raised: groups of about equal pages, one per run", () => {
  const sets = (g) => A.compGroupSets(COMPS, g, 2);
  assert.deepEqual(sets(0), ["GGN-2", "HYD-2"]); assert.deepEqual(sets(1), ["GGN-5"]);
  assert.deepEqual(sets(2), sets(0), "wraps around");
  const g1 = A.pickCompGroup(COMPS, 1, 2);
  assert.deepEqual(g1.competitors.map((c) => c.comp_id), ["GGN-5-a", "GGN-5-b", "GGN-5-c"]); assert.equal(g1.rules, COMPS.rules);
  assert.deepEqual(A.buildItems(PROPS, g1).filter((i) => i.kind === "comp").map((i) => i.key), ["comp|GGN-5-a|makemytrip"]);
  assert.equal(A.pickCompGroup(null, 0), null);
  // The next run moves on only when most of this group's pages were read.
  const items = (ok, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["c" + i, { kind: "comp", status: i < ok ? "ok" : "failed" }]));
  assert.equal(A.nextCompGroup(0, items(8, 10), 2), 1); assert.equal(A.nextCompGroup(1, items(10, 10), 2), 0);
  assert.equal(A.nextCompGroup(0, items(7, 10), 2), 0, "blocked run: the same group again next time");
  assert.equal(A.nextCompGroup(1, { a: { status: "ok" } }, 2), 1, "a run without competitor pages changes nothing");
});

test("buildItems without comp sets is unchanged", () => {
  assert.deepEqual(A.buildItems(PROPS).map((i) => i.key), A.buildItems(PROPS, null).map((i) => i.key));
  assert.equal(A.buildItems(PROPS, { competitors: "bad" }).length, 3);
});

test("competitor fields survive a failed attempt and come back in due retries", () => {
  const item = A.buildItems(PROPS, COMPS).find((i) => i.kind === "comp");
  const rec = A.recordResult({ ...item, attempts: 0 }, { ok: false, reason: "timeout", nowMs: 0 });
  assert.equal(rec.kind, "comp"); assert.equal(rec.comp_id, "GGN-5-a");
  const due = A.dueRetries({ [item.key]: rec }, rec.retryAt);
  assert.equal(due[0].kind, "comp"); assert.equal(due[0].comp_set_id, "GGN-5"); assert.equal(due[0].competitor, "A");
});

const okRes = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
const DATES = { checkin: "2026-12-10", checkout: "2026-12-11" };
const PAGE = "Hotel A\n4.3\nVery Good(188 Ratings)\n" + "Room details and policies for this stay. ".repeat(10) +
  "\nDeluxe Room\n₹ 2,400Per Night:\n\n₹ 1,800\n+ ₹ 216 taxes & fees\nBOOK THIS NOW\n";

test("competitor capture posts price AND rating to saveCompPrice only", async () => {
  const calls = [];
  const fetch = async (url, opts) => { calls.push(JSON.parse(opts.body)); return okRes({ ok: true, action: "saved" }); };
  const item = A.buildItems(PROPS, COMPS).find((i) => i.kind === "comp");
  const res = await A.processItem(item, { Parse, dates: DATES, token: "T", postUrl: "https://mock.invalid/exec", fetch, runId: 1765340000000,
    openAndExtract: async (url) => ({ title: "Hotel A", text: PAGE, url }) });
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1, "no Raw row and no saveReviews for a competitor");
  const b = calls[0];
  assert.equal(b.action, "saveCompPrice"); assert.equal(b.comp_id, "GGN-5-a"); assert.equal(b.comp_set_id, "GGN-5");
  assert.equal(b.final, 2016); assert.equal(b.listed, 2400); assert.equal(b.after_discount, 1800); assert.equal(b.sold_out, "NO");
  assert.equal(b.rating, 4.3); assert.equal(b.ratings_count, 188); assert.equal(b.run_id, "1765340000000");
  assert.equal(b.checkin, "2026-12-10");
});

test("sold-out competitor is saved as sold out with no price", async () => {
  const calls = [];
  const fetch = async (url, opts) => { calls.push(JSON.parse(opts.body)); return okRes({ ok: true }); };
  const item = A.buildItems(PROPS, COMPS).find((i) => i.kind === "comp");
  const res = await A.processItem(item, { Parse, dates: DATES, token: "T", postUrl: "https://mock.invalid/exec", fetch,
    openAndExtract: async (url) => ({ title: "Hotel A", text: "You just missed it\n" + "Some details about this hotel. ".repeat(10), url }) });
  assert.deepEqual(res, { ok: true, action: "sold_out" });
  assert.equal(calls[0].sold_out, "YES"); assert.equal(calls[0].final, null);
});

test("captcha on a competitor page is a failure, nothing posted", async () => {
  let posted = 0;
  const item = A.buildItems(PROPS, COMPS).find((i) => i.kind === "comp");
  const res = await A.processItem(item, { Parse, dates: DATES, token: "T", postUrl: "https://mock.invalid/exec", fetch: async () => { posted++; return okRes({ ok: true }); },
    openAndExtract: async (url) => ({ title: "Verify you are human", text: "captcha", url }) });
  assert.equal(res.ok, false); assert.equal(res.reason, "captcha"); assert.equal(posted, 0);
});

test("fetchCompSets reads action=compSets and validates the shape", async () => {
  let asked;
  const out = await A.fetchCompSets(async (u) => { asked = u; return okRes({ ok: true, data: COMPS }); }, "https://mock.invalid/exec", "T");
  assert.match(asked, /action=compSets/); assert.equal(out.competitors.length, 6);
  await assert.rejects(A.fetchCompSets(async () => okRes({ ok: false, error: "Unknown action: compSets" }), "https://mock.invalid/exec", "T", { attempts: 1 }));
});

test("already saved for tonight: a price or sold out counts; no price found, another night or another site does not", () => {
  const rows = [
    { comp_id: "GGN-5-a", site: "makemytrip", checkin: "2026-12-12", final: 2016, sold_out: "NO" },
    { comp_id: "GGN-2-f", site: "makemytrip", checkin: "2026-12-12", final: null, sold_out: "YES" },
    { comp_id: "HYD-2-d", site: "makemytrip", checkin: "2026-12-12", final: null, sold_out: "NO" },
    { comp_id: "HYD-2-e", site: "makemytrip", checkin: "2026-12-11", final: 1800, sold_out: "NO" },
    { comp_id: "HYD-2-g", site: "goibibo", checkin: "2026-12-12", final: 1700, sold_out: "NO" },
    { comp_id: "", site: "makemytrip", checkin: "2026-12-12", final: 1 }, null
  ];
  assert.deepEqual([...A.savedCompKeys(rows, "2026-12-12")].sort(), ["comp|GGN-2-f|makemytrip", "comp|GGN-5-a|makemytrip", "comp|HYD-2-g|goibibo"]);
  assert.equal(A.savedCompKeys(null, "2026-12-12").size, 0);
});

test("fetchCompPricing asks Apps Script for one night and one site", async () => {
  let asked;
  const fetch = async (u) => { asked = new URL(u); return okRes({ ok: true, data: [{ comp_id: "x" }] }); };
  const rows = await A.fetchCompPricing(fetch, "https://script.google.com/macros/s/X/exec", "T", { checkin: "2026-12-12", site: "makemytrip" });
  assert.deepEqual(rows, [{ comp_id: "x" }]);
  assert.deepEqual(["action", "from_date", "to_date", "site"].map((k) => asked.searchParams.get(k)), ["compPricing", "2026-12-12", "2026-12-12", "makemytrip"]);
  await assert.rejects(A.fetchCompPricing(async () => okRes({ ok: false, error: "Invalid token" }), "https://script.google.com/macros/s/X/exec", "T", { checkin: "2026-12-12" }), /Invalid token/);
});

test("our prices and Google stars already saved today: what counts and what does not", () => {
  const own = [
    { property: "Housr Wakad", site: "makemytrip", checkin: "2026-12-12", final: 1756, sold_out: "NO" },
    { property: "Housr Wakad", site: "goibibo", checkin: "2026-12-12", final: null, sold_out: "YES" },
    { property: "Housr Wakad", site: "housr", checkin: "2026-12-12", final: null, sold_out: "NO" },
    { property: "Housr Q City", site: "makemytrip", checkin: "2026-12-11", final: 951, sold_out: "NO" }
  ];
  assert.deepEqual([...A.savedOwnKeys(own, "2026-12-12")].sort(), ["Housr Wakad|goibibo", "Housr Wakad|makemytrip"]);
  const ist = (h) => Date.UTC(2026, 11, 12, h) - 330 * 60000;
  const ratings = [
    { property: "Housr Wakad", site: "google", rating: 3.8, updated_at: new Date(ist(10)).toISOString() },
    { property: "Housr Q City", site: "google", rating: 3.9, updated_at: new Date(ist(10) - 24 * 3600000).toISOString() },
    { property: "Housr Wakad", site: "makemytrip", rating: 3.5, updated_at: new Date(ist(10)).toISOString() },
    { property: "Housr Phase 1", site: "google", rating: null, updated_at: new Date(ist(10)).toISOString() },
    // 00:30 IST on 12 Dec is still 11 Dec in UTC: it counts for 12 Dec (IST).
    { property: "HSR-1", site: "google", rating: 3.9, updated_at: new Date(ist(0) + 30 * 60000).toISOString() }
  ];
  assert.deepEqual([...A.savedGoogleKeys(ratings, "2026-12-12")].sort(), ["google|HSR-1", "google|Housr Wakad"]);
  const work = [
    { key: "Housr Wakad|makemytrip", site: "makemytrip" }, { key: "Housr Wakad|housr", site: "housr" },
    { key: "comp|X|makemytrip", kind: "comp", site: "makemytrip" }, { key: "google|Housr Wakad", site: "google" }, { key: "google|Housr Q City", site: "google" }
  ];
  const r = A.skipSaved(work, { own: A.savedOwnKeys(own, "2026-12-12"), comp: new Set(["comp|X|makemytrip"]), google: A.savedGoogleKeys(ratings, "2026-12-12") });
  assert.deepEqual(r.work.map((w) => w.key), ["Housr Wakad|housr", "google|Housr Q City"]);
  assert.deepEqual(r.skipped, { own: 1, comp: 1, google: 1 });
  assert.deepEqual(A.skipSaved(work, {}).work.length, 5, "nothing known: everything is loaded");
});

test("our Goibibo once a week: spread evenly, read when due, missing, or nothing to estimate from", () => {
  const names = ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9", "P10", "P11", "P12", "P13", "P14", "P15"];
  const slots = A.goibiboSlots(names);
  const perDay = Array(7).fill(0);
  for (const v of slots.values()) perDay[v]++;
  assert.deepEqual(perDay.sort(), [2, 2, 2, 2, 2, 2, 3], "15 properties: 2-3 Goibibo pages a day");
  assert.equal(A.addDaysIso("2026-12-01", -6), "2026-11-25");
  const items = [
    { property: "A", site: "makemytrip" }, { property: "A", site: "goibibo" },
    { property: "B", site: "makemytrip" }, { property: "B", site: "goibibo" },
    { property: "C", site: "goibibo" },
    { property: "X", site: "goibibo", kind: "comp" }
  ];
  const night = "2026-12-12";
  const today = A.dayNumber(night) % 7;
  const s = A.goibiboSlots(["A", "B", "C"]);
  const recent = [
    { property: "A", site: "goibibo", checkin: "2026-12-07", final: 900, sold_out: "NO" },
    { property: "B", site: "goibibo", checkin: "2026-12-05", final: 900, sold_out: "NO" }, // 7 nights back: too old
    { property: "C", site: "goibibo", checkin: "2026-12-11", final: null, sold_out: "YES" }
  ];
  const due = A.goibiboDue(items, recent, night);
  assert.equal(due.has("A"), s.get("A") === today, "A: read only on its weekly day");
  assert.ok(due.has("B"), "B: no reading in the last 7 nights");
  assert.ok(due.has("C"), "C: no MakeMyTrip page to estimate from");
  assert.ok(!due.has("X"), "competitors are not part of this");
  const noPrice = [{ property: "A", site: "goibibo", checkin: "2026-12-11", final: null, sold_out: "NO" }];
  assert.ok(A.goibiboDue(items, noPrice, night).has("A"), "a reading without a price does not count");
});

test("run order puts our Goibibo last; a Goibibo block drops only Goibibo pages", () => {
  const w = [
    { key: "A|housr", site: "housr" }, { key: "A|makemytrip", site: "makemytrip" }, { key: "A|goibibo", site: "goibibo" },
    { key: "B|housr", site: "housr" }, { key: "B|makemytrip", site: "makemytrip" }, { key: "B|goibibo", site: "goibibo" },
    { key: "comp|X|makemytrip", site: "makemytrip", kind: "comp" }
  ];
  assert.deepEqual(A.orderForRun(w).map((i) => i.key), ["A|housr", "B|housr", "A|makemytrip", "B|makemytrip", "comp|X|makemytrip", "A|goibibo", "B|goibibo"]);
  const items = {
    "A|makemytrip": { property: "A", site: "makemytrip", status: "ok" },
    "A|goibibo": { property: "A", site: "goibibo", status: "retry", retryAt: 5 },
    "B|makemytrip": { property: "B", site: "makemytrip", status: "pending" },
    "B|goibibo": { property: "B", site: "goibibo", status: "pending" },
    "C|goibibo": { property: "C", site: "goibibo", status: "pending" }, // no MakeMyTrip: cannot be estimated
    "D|makemytrip": { property: "D", site: "makemytrip", status: "ok" },
    "D|goibibo": { property: "D", site: "goibibo", status: "ok" }
  };
  const q = ["B|makemytrip", "B|goibibo", "C|goibibo"].map((key) => ({ key, site: items[key].site }));
  const r = A.dropGoibibo(q, items);
  assert.deepEqual(r.queue.map((x) => x.key), ["B|makemytrip", "C|goibibo"]);
  assert.equal(r.items["A|goibibo"].reason, "goibibo_estimated");
  assert.equal(r.items["A|goibibo"].retryAt, null);
  assert.equal(r.items["B|goibibo"].status, "failed");
  assert.equal(r.items["C|goibibo"].status, "pending", "a Goibibo-only property keeps waiting as before");
  assert.equal(r.items["D|goibibo"].status, "ok", "a saved Goibibo page stays saved");
  assert.equal(r.items["B|makemytrip"].status, "pending");
});
