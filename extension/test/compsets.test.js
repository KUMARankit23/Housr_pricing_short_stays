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

test("competitors rotate: the comp sets are split into groups, one group per run", () => {
  assert.equal(A.COMP_GROUPS, 2);
  const sets = (g) => A.compGroupSets(COMPS, g);
  assert.deepEqual(sets(0), ["GGN-2", "HYD-2"]); assert.deepEqual(sets(1), ["GGN-5"]);
  assert.deepEqual(sets(2), sets(0), "wraps around");
  const g1 = A.pickCompGroup(COMPS, 1);
  assert.deepEqual(g1.competitors.map((c) => c.comp_id), ["GGN-5-a", "GGN-5-b", "GGN-5-c"]); assert.equal(g1.rules, COMPS.rules);
  assert.deepEqual(A.buildItems(PROPS, g1).filter((i) => i.kind === "comp").map((i) => i.key), ["comp|GGN-5-a|makemytrip"]);
  assert.equal(A.pickCompGroup(null, 0), null);
  // The next run moves on only when most of this group's pages were read.
  const items = (ok, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["c" + i, { kind: "comp", status: i < ok ? "ok" : "failed" }]));
  assert.equal(A.nextCompGroup(0, items(8, 10)), 1); assert.equal(A.nextCompGroup(1, items(10, 10)), 0);
  assert.equal(A.nextCompGroup(0, items(7, 10)), 0, "blocked run: the same group again next time");
  assert.equal(A.nextCompGroup(1, { a: { status: "ok" } }), 1, "a run without competitor pages changes nothing");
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
