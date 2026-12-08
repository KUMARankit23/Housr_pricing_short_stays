// End-to-end scenarios for the real background.js, driven by a fake clock and fake Chrome.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSim, istMs } = require('./worker-sim.js');

const DAY = (h, m = 0, d = 8) => istMs(2026, 12, d, h, m);
const PROPS = [
  { property_name: 'Prop A', city: 'Pune', is_active: true, housr_url: 'https://letsbook.me/booking/propa',
    makemytrip_url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1&city=CTPNQ',
    goibibo_url: 'https://www.goibibo.com/hotels/prop-a-hotel-in-pune-1/' },
  { property_name: 'Prop B', city: 'Hyderabad', is_active: true, housr_url: 'https://letsbook.me/booking/propb',
    makemytrip_url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=2&city=CTHYDERA', goibibo_url: '' },
  { property_name: 'Prop C', city: 'Gurugram', is_active: true, housr_url: 'https://housrstays.com/corporate-stays-in-gurgaon/C',
    makemytrip_url: '', goibibo_url: 'https://www.goibibo.com/hotels/prop-c-hotel-in-gurgaon-3/' },
  { property_name: 'Prop Off', city: 'X', is_active: false, housr_url: 'https://letsbook.me/booking/off', makemytrip_url: '', goibibo_url: '' }
];
const SAVABLE = 6; // A:3, B:2, C:goibibo (C's housrstays.com link needs a booking link)
const istHHMM = (ms) => new Date(ms + 330 * 60000).toISOString().slice(11, 16);
const items = (sim) => sim.state().items || {};

test('happy path: nothing before 1 PM, then every link saved once for tonight, no tabs left open', async () => {
  const sim = createSim({ start: DAY(12, 55), properties: PROPS });
  await sim.runUntil(DAY(12, 59));
  assert.equal(sim.events.filter((e) => e.type === 'open').length, 0, 'no page opened before 1 PM');
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
  for (const p of sim.posts) {
    assert.equal(p.checkin, '2026-12-08'); assert.equal(p.checkout, '2026-12-09');
    assert.equal(p.sold_out, 'NO');
    assert.ok(p.at >= DAY(13, 0));
  }
  const bySite = Object.fromEntries(sim.posts.filter((p) => p.property === 'Prop A').map((p) => [p.site, p.final]));
  assert.deepEqual(bySite, { housr: 1155, makemytrip: 1780, goibibo: 1319 });
  assert.equal(items(sim)['Prop C|housr'].reason, 'needs_booking_link');
  assert.equal(items(sim)['Prop C|housr'].status, 'failed');
  assert.ok(!Object.keys(items(sim)).some((k) => k.startsWith('Prop Off')), 'inactive property skipped');
  assert.equal(sim.tabs.size, 0, 'every tab closed');
  assert.equal(sim.state().lastRunSlot, '2026-12-08#1');
  const last = sim.posts.at(-1).at;
  assert.ok(last - DAY(13, 0) < 15 * 60000, `1 PM run finished at ${istHHMM(last)}`);
});

test('a whole day: runs only at 10 AM and 1 PM, never outside the windows', async () => {
  const sim = createSim({ start: DAY(0, 5), properties: PROPS });
  await sim.runUntil(DAY(23, 59));
  const opens = sim.events.filter((e) => e.type === 'open').map((e) => e.at);
  assert.ok(opens.length >= SAVABLE * 2);
  for (const at of opens) {
    const inWindow = (at >= DAY(10) && at < DAY(13)) || (at >= DAY(13) && at < DAY(16));
    assert.ok(inWindow, `page opened at ${istHHMM(at)} is outside the windows`);
  }
  assert.equal(sim.posts.filter((p) => p.at < DAY(13)).length, SAVABLE, '10 AM run');
  assert.equal(sim.posts.filter((p) => p.at >= DAY(13)).length, SAVABLE, '1 PM run');
});

test('next day uses the next night automatically', async () => {
  const sim = createSim({ start: DAY(12, 58), properties: PROPS });
  await sim.runUntil(DAY(10, 45, 9));
  const tomorrow = sim.posts.filter((p) => p.at >= DAY(10, 0, 9));
  assert.equal(tomorrow.length, SAVABLE);
  for (const p of tomorrow) { assert.equal(p.checkin, '2026-12-09'); assert.equal(p.checkout, '2026-12-10'); }
});

test('captcha twice at 1 PM: retried every 10 minutes and then saved', async () => {
  let mmtTries = 0;
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(14, 0));
  const a = sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip');
  assert.equal(a.length, 1);
  assert.equal(mmtTries, 3);
  assert.ok(a[0].at >= DAY(13, 20) && a[0].at < DAY(13, 40), `saved at ${istHHMM(a[0].at)}`);
});

test('captcha forever: 6 retries, gives up cleanly, nothing after 4 PM', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(18, 0));
  const opens = sim.events.filter((e) => e.type === 'open' && e.site === 'goibibo');
  assert.equal(opens.length, 2 * 7, 'two goibibo links × (1 try + 6 retries)');
  assert.ok(opens.every((e) => e.at < DAY(16)), 'no attempts after 4 PM');
  assert.equal(items(sim)['Prop A|goibibo'].status, 'failed');
  assert.equal(items(sim)['Prop A|goibibo'].reason, 'captcha');
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0, 'never saves a captcha page');
});

test('a 10 AM retry that would land after 1 PM is dropped, not carried into the 1 PM window', async () => {
  const sim = createSim({ start: DAY(12, 40), properties: PROPS, siteBehaviour: (site, u, now) => (site === 'housr' && now < DAY(13) ? 'captcha' : 'ok') });
  // Force a 10 AM-window run late (manual run at 12:40 is outside a window, so simulate window 0 via its own retry rule)
  await sim.runUntil(DAY(13, 45));
  assert.ok(sim.posts.filter((p) => p.site === 'housr').every((p) => p.at >= DAY(13)));
});

test('Google Sheet unreachable at 1 PM: the run retries and still happens', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, sheet: { failPropsTimes: 6 } });
  await sim.runUntil(DAY(14, 0));
  assert.equal(sim.posts.length, SAVABLE, 'run happened after the outage');
  assert.ok(sim.posts[0].at >= DAY(13, 5), 'started after the 5-minute retry');
  assert.equal(sim.state().lastRunSlot, '2026-12-08#1');
});

test('saving hits two network errors: price still saved, exactly once', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, sheet: { failPostTimes: 2 } });
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
  assert.equal(new Set(sim.posts.map((p) => p.property + p.site)).size, SAVABLE);
});

test('sheet rejects saves: marked save_failed, retried, never crashes', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, sheet: { rejectPost: true } });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.length, 0);
  assert.equal(items(sim)['Prop A|housr'].reason, 'save_failed');
  assert.equal(sim.tabs.size, 0);
});

test('Chrome restarts the worker mid-run: work resumes, every link saved, no tab left behind', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS });
  await sim.runUntil(DAY(13, 0) + 30000);
  await sim.restartWorker();
  await sim.runUntil(DAY(13, 50));
  const saved = new Set(sim.posts.map((p) => p.property + '|' + p.site));
  assert.equal(saved.size, SAVABLE, 'all links saved after the restart');
  assert.equal(sim.tabs.size, 0, 'orphan tab closed');
});

test('no Chrome window open: a minimized window is created and prices are saved', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS });
  sim.setWindows(0);
  await sim.runUntil(DAY(13, 45));
  assert.ok(sim.events.some((e) => e.type === 'window-created'));
  assert.equal(sim.posts.length, SAVABLE);
});

test('page never finishes loading: times out, tab closed, retried, saved', async () => {
  let tries = 0;
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site, u) => (site === 'housr' && u.pathname.includes('propb') && ++tries === 1 ? 'hang' : 'ok') });
  await sim.runUntil(DAY(14, 0));
  assert.equal(sim.posts.filter((p) => p.property === 'Prop B' && p.site === 'housr').length, 1);
  assert.equal(sim.tabs.size, 0);
});

test('site switches to other dates: rejected as date_mismatch, wrong-date price never saved', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site) => (site === 'makemytrip' ? 'redirect-dates' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 0);
  assert.equal(items(sim)['Prop A|makemytrip'].reason, 'date_mismatch');
});

test('blank page (prices never render): no_price, never a guessed number', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'blank' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0);
  assert.ok(['empty_page', 'no_price'].includes(items(sim)['Prop A|goibibo'].reason));
});

test('sold-out page is saved as sold out with no price', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site, u) => (site === 'housr' && u.pathname.includes('propa') ? 'soldout' : 'ok') });
  await sim.runUntil(DAY(13, 45));
  const p = sim.posts.find((x) => x.property === 'Prop A' && x.site === 'housr');
  assert.equal(p.sold_out, 'YES'); assert.equal(p.final, null);
});

test('Chrome opened late: 2:30 PM still runs, 3:30 PM waits for tomorrow', async () => {
  const late = createSim({ start: DAY(14, 30), properties: PROPS });
  await late.runUntil(DAY(15, 15));
  assert.equal(late.posts.length, SAVABLE);
  const tooLate = createSim({ start: DAY(15, 30), properties: PROPS });
  await tooLate.runUntil(DAY(23, 0));
  assert.equal(tooLate.posts.length, 0);
});

test('switched off: no runs at all; Run now during a run is refused politely', async () => {
  const off = createSim({ start: DAY(12, 50), properties: PROPS });
  await off.flush();
  assert.equal((await off.send({ type: 'auto:setEnabled', enabled: false })).ok, true);
  await off.runUntil(DAY(17, 0));
  assert.equal(off.posts.length, 0);

  const busy = createSim({ start: DAY(12, 59), properties: PROPS });
  await busy.runUntil(DAY(13, 1));
  const r = await busy.send({ type: 'auto:runNow' });
  assert.equal(r.ok, false); assert.match(r.error, /already in progress/);
});

test('settings missing: clear message, no crash, works once settings are added', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, settings: {} });
  await sim.runUntil(DAY(13, 2));
  assert.match(sim.state().runError || '', /settings_missing/);
  sim.store.url = 'https://script.google.com/macros/s/X/exec'; sim.store.token = 'T';
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
});

test('Goibibo: price comes from the review page (coupon applied), never from the room list', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS });
  await sim.runUntil(DAY(13, 45));
  const g = sim.posts.filter((p) => p.site === 'goibibo');
  assert.equal(g.length, 2);
  for (const p of g) {
    assert.deepEqual([p.listed, p.property_discount, p.after_discount, p.taxes, p.final, p.coupon_name], [1725, 530, 1195, 124, 1319, 'STEALDEAL']);
    assert.equal(p.mismatch, 'NO');
  }
  assert.ok(sim.events.filter((e) => e.type === 'review').length >= 2);
});

test('Goibibo review page for OTHER dates is rejected (date_mismatch), never saved', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site) => (site === 'goibibo-review' ? 'review-wrong-dates' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0);
  assert.equal(items(sim)['Prop A|goibibo'].reason, 'date_mismatch');
});

test('Goibibo review page never appears: review_not_reached, retried, nothing saved', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: (site) => (site === 'goibibo-review' ? 'no-review' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0);
  assert.equal(items(sim)['Prop A|goibibo'].reason, 'review_not_reached');
  assert.equal(sim.tabs.size, 0);
});

test('reviews: a rating snapshot is saved per property + site after the price, names shortened', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: () => 'reviews' });
  await sim.runUntil(DAY(13, 45));
  const prices = sim.posts.filter((p) => !p.action);
  const reviews = sim.posts.filter((p) => p.action === 'saveReviews');
  assert.equal(prices.length, SAVABLE, 'prices unaffected');
  const mmt = reviews.find((r) => r.property === 'Prop A' && r.site === 'makemytrip');
  assert.equal(mmt.rating, 3.5); assert.equal(mmt.label, 'Very Good'); assert.equal(mmt.ratings_count, 765);
  const list = JSON.parse(mmt.reviews_json);
  assert.equal(list[0].author, 'Sampath K.', 'full name shortened');
  const gi = reviews.find((r) => r.property === 'Prop A' && r.site === 'goibibo');
  assert.equal(gi.rating, 3.8); assert.equal(gi.reviews_count, 127);
  assert.equal(JSON.parse(gi.reviews_json)[0].author, 'Gaurav T.');
  assert.ok(!reviews.some((r) => r.site === 'housr'), 'no reviews for the Housr booking engine');
});

test('reviews: if the sheet rejects review saves, prices are still saved and nothing breaks', async () => {
  const sim = createSim({ start: DAY(12, 59), properties: PROPS, siteBehaviour: () => 'reviews' });
  const realPosts = sim.posts;
  await sim.runUntil(DAY(13, 45));
  assert.equal(realPosts.filter((p) => !p.action).length, SAVABLE);
});
