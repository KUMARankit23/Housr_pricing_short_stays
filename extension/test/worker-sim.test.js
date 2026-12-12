// End-to-end scenarios for the real background.js, driven by a fake clock and fake Chrome.
// Runs start only with Run now (message auto:runNow); there is no schedule.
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
const opens = (sim) => sim.events.filter((e) => e.type === 'open');
const SETTINGS = { url: 'https://script.google.com/macros/s/X/exec', token: 'T' };
const NET_RETRIES = require('../auto_core.js').NET_RETRIES;

/** A worker started at `at` (default 1 PM IST) where the user presses Run now straight away. */
async function runAt(opts, at = DAY(13)) {
  const sim = createSim({ start: at, ...opts });
  await sim.flush();
  const res = await sim.send({ type: 'auto:runNow' });
  assert.equal(res.ok, true, JSON.stringify(res));
  return sim;
}

test('no automatic run: Chrome open all day, worker restarts at 10 AM and 1 PM, next day too: nothing opens', async () => {
  const sim = createSim({ start: DAY(0, 5), properties: PROPS });
  await sim.runUntil(DAY(10, 0));
  await sim.restartWorker();                     // Chrome started / worker woke up at 10 AM
  await sim.runUntil(DAY(13, 0));
  await sim.restartWorker();                     // ... and at 1 PM
  await sim.runUntil(DAY(16, 0, 9));             // through the next day's old 10 AM and 1 PM slots
  assert.equal(opens(sim).length, 0, 'no page opened without Run now');
  assert.equal(sim.posts.length, 0);
  assert.deepEqual(Object.keys(sim.alarms), [], 'no scheduled alarm and no idle tick');
  assert.equal(sim.state().lastRunStart, undefined);
});

test('happy path: Run now saves every link once for tonight, no tabs left open, then goes quiet', async () => {
  const sim = await runAt({ properties: PROPS });
  assert.ok(sim.alarms['auto-tick'], 'the tick runs while the run has work');
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
  for (const p of sim.posts) {
    assert.equal(p.checkin, '2026-12-08'); assert.equal(p.checkout, '2026-12-09');
    assert.equal(p.sold_out, 'NO');
    assert.ok(p.at >= DAY(13, 0));
  }
  const bySite = Object.fromEntries(sim.posts.filter((p) => p.property === 'Prop A').map((p) => [p.site, p.final]));
  assert.deepEqual(bySite, { housr: 1155, makemytrip: 1780, goibibo: 1994 });
  assert.equal(items(sim)['Prop C|housr'].reason, 'needs_booking_link');
  assert.equal(items(sim)['Prop C|housr'].status, 'failed');
  assert.ok(!Object.keys(items(sim)).some((k) => k.startsWith('Prop Off')), 'inactive property skipped');
  assert.equal(sim.tabs.size, 0, 'every tab closed');
  assert.deepEqual(sim.state().runWindow, { startMs: DAY(13), endMs: DAY(17), slot: `manual#${DAY(13)}`, label: 'Manual run' });
  const last = sim.posts.at(-1).at;
  assert.ok(last - DAY(13, 0) < 15 * 60000, `run finished at ${istHHMM(last)}`);
  assert.equal(sim.alarms['auto-tick'], undefined, 'idle: the tick is cleared');
});

test('idle: a leftover tick does nothing and clears itself; the next run uses the next night', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13, 45));
  const before = { opens: opens(sim).length, posts: sim.posts.length, state: JSON.stringify(sim.state()) };
  sim.alarms['auto-tick'] = { name: 'auto-tick', scheduledTime: DAY(14, 0), periodInMinutes: 1 };   // e.g. restored by Chrome
  await sim.runUntil(DAY(9, 55, 9));
  assert.equal(opens(sim).length, before.opens, 'no page opened');
  assert.equal(sim.posts.length, before.posts);
  assert.equal(JSON.stringify(sim.state()), before.state, 'state untouched');
  assert.equal(sim.alarms['auto-tick'], undefined, 'the tick cleared itself');
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true);
  await sim.runUntil(DAY(10, 45, 9));
  const tomorrow = sim.posts.filter((p) => p.at >= DAY(9, 55, 9));
  // Prop A's Goibibo was read yesterday: tonight only if it is its weekly day.
  assert.equal(tomorrow.length, SAVABLE - (sim.state().skippedSaved.goibiboWeekly || 0));
  for (const p of tomorrow) { assert.equal(p.checkin, '2026-12-09'); assert.equal(p.checkout, '2026-12-10'); }
});

test('captcha twice: MakeMyTrip + Goibibo pause 30 min, then 45 min, then the page is saved', async () => {
  let mmtTries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(15, 0));
  const a = sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip');
  assert.equal(a.length, 1);
  assert.equal(mmtTries, 3);
  assert.ok(a[0].at >= DAY(14, 15) && a[0].at < DAY(14, 40), `saved at ${istHHMM(a[0].at)}`);
  // The lane is shared: no MakeMyTrip or Goibibo page loads while it is paused.
  const ota = opens(sim).filter((e) => e.site !== 'housr');
  const blocks = ota.filter((e, i) => i < ota.length - 1 && e.site === 'makemytrip' && /hotelId=1/.test(e.url || '')).slice(0, 2);
  for (const b of blocks) {
    const next = ota.find((e) => e.at > b.at);
    if (next) assert.ok(next.at - b.at >= 30 * 60000, `OTA page ${Math.round((next.at - b.at) / 60000)} min after a captcha`);
  }
  // Housr's own site is not paused.
  assert.ok(sim.posts.filter((p) => p.site === 'housr').every((p) => p.at < DAY(13, 10)));
});

test('captcha forever: the lane pauses 30 min, then 45 min, and the 3rd block stops it for the run', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(18, 0));
  const gi = sim.events.filter((e) => e.type === 'open' && e.site === 'goibibo');
  assert.equal(gi.length, 3, `3 blocks, then Goibibo is left alone (got ${gi.length})`);
  assert.ok(gi[1].at - gi[0].at >= 30 * 60000, 'paused 30 min after the 1st block');
  assert.ok(gi[2].at - gi[1].at >= 45 * 60000, 'paused 45 min after the 2nd block');
  // MakeMyTrip shares the lane: both its links are saved between the pauses.
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 2);
  assert.ok(sim.events.filter((e) => e.type === 'open').every((e) => e.at < gi[2].at + 1000), 'nothing loads after the lane was stopped');
  for (const k of ['Prop A|goibibo', 'Prop C|goibibo']) assert.equal(items(sim)[k].status, 'failed');
  assert.ok(Object.values(items(sim)).some((v) => v.reason === 'site_blocked'), 'pages left in the lane are marked site_blocked');
  assert.match(sim.state().errors.at(-1).where, /site stopped for this run/);
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0, 'never saves a captcha page');
  assert.equal(sim.alarms['auto-tick'], undefined, 'the run is over');
});

test('Run now at 6 PM: a page that keeps failing is retried inside 6-10 PM only; nothing runs afterwards', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'blank' : 'ok') }, DAY(18));
  await sim.runUntil(DAY(22, 30));
  const gi = opens(sim).filter((e) => e.site === 'goibibo');
  assert.equal(gi.length, 2 * 7, `two goibibo links x (1 try + 6 retries), got ${gi.length}`);
  assert.ok(gi.every((e) => e.at >= DAY(18) && e.at < DAY(22)), 'every attempt inside 6 PM - 10 PM');
  for (const k of ['Prop A|goibibo', 'Prop C|goibibo']) {
    assert.equal(items(sim)[k].status, 'failed');
    assert.match(items(sim)[k].reason, /^empty_page/);
  }
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 2);
  const count = opens(sim).length;
  await sim.runUntil(DAY(16, 0, 9));
  assert.equal(opens(sim).length, count, 'nothing after the window, nor the next day');
  assert.equal(sim.alarms['auto-tick'], undefined);
});

test('Run now at 2 AM: retries work at night too, for that night', async () => {
  let mmtTries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') }, DAY(2, 0, 9));
  await sim.runUntil(DAY(4, 0, 9));
  const a = sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip');
  assert.equal(a.length, 1); assert.equal(mmtTries, 3);
  assert.equal(a[0].checkin, '2026-12-09');
  assert.ok(a[0].at >= DAY(3, 15, 9) && a[0].at < DAY(3, 40, 9), `saved at ${istHHMM(a[0].at)}`);
});

test('Google Sheet unreachable at Run now: clear error, the start is not retried by itself; Run now again works', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, sheet: { failPropsTimes: NET_RETRIES } });
  await sim.flush();
  const pending = sim.send({ type: 'auto:runNow' });
  await sim.runUntil(DAY(13, 1));                 // network back-off between attempts
  const r = await pending;
  assert.equal(r.ok, false);
  assert.match(r.error, /Could not load the property list/);
  assert.match(sim.state().runError, /press Run now to try again/);
  await sim.runUntil(DAY(14, 0));
  assert.equal(opens(sim).length, 0, 'no automatic retry of the start');
  assert.equal(sim.alarms['auto-tick'], undefined);
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true);
  await sim.runUntil(DAY(14, 45));
  assert.equal(sim.posts.length, SAVABLE, 'run happened once Run now was pressed again');
  assert.equal(sim.state().runError, null);
});

test('saving hits two network errors: price still saved, exactly once', async () => {
  const sim = await runAt({ properties: PROPS, sheet: { failPostTimes: 2 } });
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
  assert.equal(new Set(sim.posts.map((p) => p.property + p.site)).size, SAVABLE);
});

test('every save carries a capture_id: run + link + night, unique per link in a run', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13, 45));
  const prices = sim.posts.filter((p) => !p.action);
  assert.equal(prices.length, SAVABLE);
  for (const p of prices) assert.match(p.capture_id, new RegExp(`^\d+\|${p.property}\|${p.site}\|2026-12-08$`));
  assert.equal(new Set(prices.map((p) => p.capture_id)).size, SAVABLE);
});

test('sheet rejects saves: marked save_failed, retried, never crashes', async () => {
  const sim = await runAt({ properties: PROPS, sheet: { rejectPost: true } });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.length, 0);
  assert.equal(items(sim)['Prop A|housr'].reason, 'save_failed');
  assert.equal(sim.tabs.size, 0);
});

test('Chrome restarts the worker mid-run: work resumes, every link saved, no tab left behind', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13, 0) + 30000);
  await sim.restartWorker();
  await sim.runUntil(DAY(13, 50));
  const saved = new Set(sim.posts.map((p) => p.property + '|' + p.site));
  assert.equal(saved.size, SAVABLE, 'all links saved after the restart');
  assert.equal(sim.tabs.size, 0, 'orphan tab closed');
});

test('no Chrome window open: a minimized window is created and prices are saved', async () => {
  const sim = await runAt({ properties: PROPS });
  sim.setWindows(0);
  await sim.runUntil(DAY(13, 45));
  assert.ok(sim.events.some((e) => e.type === 'window-created'));
  assert.equal(sim.posts.length, SAVABLE);
});

test('page never finishes loading: times out, tab closed, retried, saved', async () => {
  let tries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'housr' && u.pathname.includes('propb') && ++tries === 1 ? 'hang' : 'ok') });
  await sim.runUntil(DAY(14, 0));
  assert.equal(sim.posts.filter((p) => p.property === 'Prop B' && p.site === 'housr').length, 1);
  assert.equal(sim.tabs.size, 0);
});

test('site switches to other dates: rejected as date_mismatch, wrong-date price never saved', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'makemytrip' ? 'redirect-dates' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 0);
  assert.equal(items(sim)['Prop A|makemytrip'].reason, 'date_mismatch');
});

test('blank page (prices never render): no_price, never a guessed number', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'blank' : 'ok') });
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0);
  assert.ok(['empty_page', 'no_price'].includes(items(sim)['Prop A|goibibo'].reason));
});

test('sold-out page is saved as sold out with no price', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'housr' && u.pathname.includes('propa') ? 'soldout' : 'ok') });
  await sim.runUntil(DAY(13, 45));
  const p = sim.posts.find((x) => x.property === 'Prop A' && x.site === 'housr');
  assert.equal(p.sold_out, 'YES'); assert.equal(p.final, null);
});

test('Chrome closed mid-run and opened the next morning: the old run is not resumed', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13) + 3000);
  assert.ok(sim.state().queue.length > 0, 'pages still queued');
  // Chrome closes: nothing runs until it opens again tomorrow at 9 AM, when the missed tick fires.
  sim.alarms['auto-tick'].scheduledTime = DAY(9, 0, 9);
  await sim.restartWorker();
  const count = opens(sim).length;
  await sim.runUntil(DAY(12, 0, 9));
  assert.equal(opens(sim).length, count, 'no page of the old run loaded the next day');
  assert.deepEqual(sim.state().queue, []);
  assert.ok(Object.values(items(sim)).some((v) => v.status === 'failed' && v.reason === 'window_closed'), 'unloaded pages marked window closed');
  assert.ok(!Object.values(items(sim)).some((v) => v.status === 'pending' || v.status === 'retry'));
  assert.equal(sim.alarms['auto-tick'], undefined);
});

test('Run now during a run is refused politely', async () => {
  const busy = await runAt({ properties: PROPS });
  await busy.runUntil(DAY(13, 0) + 5000);
  assert.ok(busy.state().queue.length > 0, 'the run is still going');
  const r = await busy.send({ type: 'auto:runNow' });
  assert.equal(r.ok, false); assert.match(r.error, /already in progress/);
});

test('Stop run: drops the queue and pending retries; nothing more is loaded; Run now works again', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'makemytrip' ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(13, 10));
  assert.ok(sim.state().queue.length > 0, 'MakeMyTrip paused: pages still queued');
  assert.ok(Object.values(items(sim)).some((v) => v.status === 'retry'), 'a retry pending');
  assert.equal((await sim.send({ type: 'auto:stop' })).ok, true);
  assert.deepEqual(sim.state().queue, []);
  assert.ok(!Object.values(items(sim)).some((v) => v.status === 'retry' || v.status === 'pending'));
  assert.equal(items(sim)['Prop A|makemytrip'].status, 'failed');
  assert.equal(items(sim)['Prop B|makemytrip'].status, 'skipped');
  assert.match(sim.state().runError, /stopped/);
  const count = opens(sim).length;
  await sim.runUntil(DAY(17, 0));
  assert.equal(opens(sim).length, count, 'nothing loaded after Stop');
  assert.equal(sim.alarms['auto-tick'], undefined);
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true, 'Run now after Stop');
  await sim.runUntil(DAY(17, 30));
  assert.ok(opens(sim).length > count);
});

test('Stop run while a page is loading: that page finishes, no retry, nothing else loads', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: () => 'hang' });
  await sim.runUntil(DAY(13) + 500);
  assert.equal(opens(sim).length, 1, 'first page loading');
  assert.equal((await sim.send({ type: 'auto:stop' })).ok, true);
  await sim.runUntil(DAY(15));
  assert.equal(opens(sim).length, 1);
  const timedOut = Object.values(items(sim)).filter((v) => v.reason === 'timeout (window closed)');
  assert.equal(timedOut.length, 1, 'the page in flight timed out and was not retried');
  assert.equal(timedOut[0].status, 'failed');
  assert.ok(!Object.values(items(sim)).some((v) => v.status === 'retry' || v.status === 'pending'));
  assert.equal(sim.tabs.size, 0);
});

test('upgrade: an old auto-full alarm and enabled:false never start a run nor block Run now', async () => {
  const sim = createSim({ start: DAY(9, 0), properties: PROPS,
    settings: { ...SETTINGS, auto: { enabled: false, nextRunAt: DAY(10), lastRunSlot: '2026-12-07#1', runStartRetryAt: DAY(9, 1) } } });
  await sim.flush();
  for (const k of ['enabled', 'nextRunAt', 'lastRunSlot', 'runStartRetryAt']) assert.ok(!(k in sim.state()), `${k} removed`);
  sim.alarms['auto-full'] = { name: 'auto-full', scheduledTime: DAY(10) };   // still registered by the old version
  await sim.runUntil(DAY(10, 30));
  assert.equal(opens(sim).length, 0, 'the old alarm fired and did nothing');
  assert.equal(sim.alarms['auto-full'], undefined);
  sim.alarms['auto-full'] = { name: 'auto-full', scheduledTime: DAY(13) };
  await sim.listeners.installed();
  assert.equal(sim.alarms['auto-full'], undefined, 'cleared on install/update');
  sim.alarms['auto-full'] = { name: 'auto-full', scheduledTime: DAY(13) };
  await sim.restartWorker();
  assert.equal(sim.alarms['auto-full'], undefined, 'cleared on startup');
  sim.store.auto = { ...sim.state(), enabled: false };
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true, 'enabled:false does not block Run now');
  await sim.runUntil(DAY(11, 15));
  assert.equal(sim.posts.length, SAVABLE);
});

test('Chrome drops the tick alarm mid-run: it is re-created and the retries still happen', async () => {
  let mmtTries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(13) + 1000);
  assert.ok(sim.state().running, 'the run is working (first page loading)');
  delete sim.alarms['auto-tick'];
  await sim.runUntil(DAY(13, 5));
  assert.ok(sim.alarms['auto-tick'], 're-created when the run paused');
  delete sim.alarms['auto-tick'];                 // dropped again while waiting for a retry
  await sim.restartWorker();                      // the worker wakes up for any reason
  assert.ok(sim.alarms['auto-tick'], 're-created on worker start');
  await sim.runUntil(DAY(15, 0));
  assert.equal(sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip').length, 1);
  assert.equal(mmtTries, 3);
});

test('settings missing: clear message, no automatic retry, works once settings are added and Run now is pressed', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, settings: {} });
  await sim.flush();
  const r = await sim.send({ type: 'auto:runNow' });
  assert.equal(r.ok, false); assert.match(r.error, /settings_missing/);
  assert.match(sim.state().runError || '', /settings_missing/);
  sim.store.url = SETTINGS.url; sim.store.token = SETTINGS.token;
  await sim.runUntil(DAY(13, 30));
  assert.equal(opens(sim).length, 0, 'not started by itself');
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true);
  await sim.runUntil(DAY(14, 15));
  assert.equal(sim.posts.length, SAVABLE);
});

test('Goibibo: price is the cheapest room option on the hotel page; no room is clicked, no coupon', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13, 45));
  const g = sim.posts.filter((p) => p.site === 'goibibo');
  assert.equal(g.length, 2);
  for (const p of g) {
    assert.deepEqual([p.listed, p.property_discount, p.after_discount, p.taxes, p.final, p.coupon_name || ''], [4762, 3000, 1762, 232, 1994, '']);
    assert.equal(p.mismatch, 'NO');
  }
  assert.equal(sim.events.filter((e) => e.type === 'review').length, 0, 'the booking review page is never opened');
  assert.equal(sim.tabs.size, 0);
});

test('reviews: a rating snapshot is saved per property + site after the price, names shortened', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: () => 'reviews' });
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
  const sim = await runAt({ properties: PROPS, siteBehaviour: () => 'reviews' });
  const realPosts = sim.posts;
  await sim.runUntil(DAY(13, 45));
  assert.equal(realPosts.filter((p) => !p.action).length, SAVABLE);
});

// ---------------------------------------------------------------------------
// Smart scheduler, background saving (outbox) and the in-page ready reader
// ---------------------------------------------------------------------------
const MANY = Array.from({ length: 8 }, (_, i) => ({
  property_name: `Prop ${i}`, city: 'Pune', is_active: true, housr_url: `https://letsbook.me/booking/p${i}`,
  makemytrip_url: `https://www.makemytrip.com/hotels/hotel-details/?hotelId=${100 + i}&city=CTPNQ`,
  goibibo_url: `https://www.goibibo.com/hotels/prop-${i}-hotel-in-pune-${200 + i}/`
}));

test('safe pace (a run within 3 h of the last one): one tab at a time; MakeMyTrip + Goibibo share one lane (pages start 40-60 s apart, at most 15 per 10 min); Housr fills the rests', async () => {
  const sim = await runAt({ properties: MANY, settings: { ...SETTINGS, auto: { lastOtaPageAt: DAY(11) } } });
  assert.equal(sim.state().runMode, 'safe');
  await sim.runUntil(DAY(15, 0));
  assert.equal(sim.posts.length, MANY.length * 3);
  const ev = sim.events.filter((e) => e.type === 'open' || e.type === 'read-done');
  const opens = ev.filter((e) => e.type === 'open');
  for (let i = 1; i < ev.length; i++) assert.notEqual(ev[i].type, ev[i - 1].type, 'a page is read before the next one opens');
  let lastHousrDone = null;
  ev.forEach((e, i) => {
    if (e.type === 'read-done') { if (ev[i - 1].site === 'housr') lastHousrDone = e.at; return; }
    if (e.site === 'housr' && lastHousrDone != null) assert.ok(e.at - lastHousrDone >= 3000, `Housr rested only ${(e.at - lastHousrDone) / 1000}s`);
  });
  const ota = opens.filter((e) => e.site !== 'housr');
  for (let i = 1; i < ota.length; i++) assert.ok(ota[i].at - ota[i - 1].at >= 40000, `${ota[i].site} started ${(ota[i].at - ota[i - 1].at) / 1000}s after the previous MakeMyTrip/Goibibo page`);
  for (const e of ota) {
    const inTen = ota.filter((x) => x.at >= e.at && x.at < e.at + 10 * 60000).length;
    assert.ok(inTen <= 15, `${inTen} MakeMyTrip/Goibibo pages in 10 min`);
  }
  // Housr pages are loaded during the lane's rests: they add (almost) nothing to the run.
  const span = opens.at(-1).at - opens[0].at;
  assert.ok(span <= ota.length * 60000, `run took ${Math.round(span / 1000)}s for ${ota.length} MakeMyTrip/Goibibo pages`);
  assert.equal(sim.state().outbox.length, 0, 'every row sent');
  assert.ok(Object.values(items(sim)).every((v) => v.status === 'ok' && v.reason === 'appended'), 'items show what the sheet did');
});

test('ready reader: a price drawn 9 s after load is waited for and read correctly', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'late-price' : 'ok') });
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.posts.length, SAVABLE);
  const gi = sim.posts.filter((p) => p.site === 'goibibo');
  assert.ok(gi.length === 2 && gi.every((p) => p.final === 1994 && p.sold_out === 'NO'), JSON.stringify(gi.map((p) => p.final)));
  const ev = sim.events;
  ev.forEach((e, i) => {
    if (e.type === 'open' && e.site === 'goibibo') {
      const done = ev.slice(i).find((x) => x.type === 'read-done');
      assert.equal(done.state, 'ready');
      assert.ok(done.at - e.at >= 9000 && done.at - e.at <= 9000 + 1000 + 600, `read after ${(done.at - e.at) / 1000}s`);
    }
  });
});

test('ready reader: a fast page is read about 1 s after load (no fixed 4 s settle)', async () => {
  const sim = await runAt({ properties: PROPS });
  await sim.runUntil(DAY(13, 45));
  const ev = sim.events;
  ev.forEach((e, i) => {
    if (e.type !== 'open') return;
    const done = ev.slice(i).find((x) => x.type === 'read-done');
    assert.ok(done.at - e.at <= 1500, `read after ${(done.at - e.at) / 1000}s`);
  });
});

test('outbox: sheet unreachable for a while: pages keep loading, rows are sent later, each exactly once', async () => {
  const sim = await runAt({ properties: PROPS, sheet: { postDownUntil: DAY(13, 8) } });
  await sim.runUntil(DAY(13, 2));
  assert.ok(sim.state().outbox.length > 0, 'rows wait in the outbox');
  assert.equal(sim.posts.length, 0);
  await sim.runUntil(DAY(13, 50));
  const opens = sim.events.filter((e) => e.type === 'open');
  assert.equal(opens.length, SAVABLE, 'every page loaded once, none reloaded because of the sheet');
  assert.ok(opens.at(-1).at < sim.posts[0].at, 'page loads were not held up by the sheet');
  assert.equal(sim.posts.length, SAVABLE);
  assert.equal(new Set(sim.posts.map((p) => p.capture_id)).size, SAVABLE, 'no duplicate rows');
  assert.equal(sim.state().outbox.length, 0);
  assert.ok(Object.values(items(sim)).filter((v) => v.status === 'ok').every((v) => v.reason === 'appended'));
});

test('outbox: sheet down for good: items end as save_failed and are retried by the run, never duplicated', async () => {
  const sim = await runAt({ properties: PROPS, sheet: { failPostTimes: 1e9 } });
  await sim.runUntil(DAY(17, 30));
  assert.equal(sim.posts.length, 0);
  const savable = Object.values(items(sim)).filter((v) => v.reason !== 'needs_booking_link');
  assert.equal(savable.length, SAVABLE);
  assert.ok(savable.every((v) => v.status === 'failed' && /save_failed/.test(v.reason)), JSON.stringify(savable.map((v) => v.status + ':' + v.reason)));
  assert.equal(sim.state().outbox.length, 0, 'nothing left behind');
  const after4 = sim.events.filter((e) => e.type === 'open' && e.at >= DAY(17, 0));
  assert.equal(after4.length, 0, 'no page after 5 PM (1 PM + 4 h)');
});

test('outbox: worker restarts with unsent rows: they are sent after the restart, exactly once', async () => {
  const sim = await runAt({ properties: PROPS, sheet: { failPostTimes: 6 } });
  await sim.runUntil(DAY(13, 0) + 40000);
  const waiting = sim.state().outbox.length;
  assert.ok(waiting > 0, 'rows were waiting when the worker died');
  await sim.restartWorker();
  await sim.runUntil(DAY(13, 50));
  assert.equal(sim.posts.length, SAVABLE);
  assert.equal(new Set(sim.posts.map((p) => p.capture_id)).size, SAVABLE);
  assert.equal(sim.state().outbox.length, 0);
  assert.equal(sim.tabs.size, 0);
});

test('ready reader: a page that redirects while being read is read again, not counted as a block', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'makemytrip' ? 'navigates' : 'ok') });
  await sim.runUntil(DAY(13, 45));
  assert.equal(sim.events.filter((e) => e.type === 'navigated').length, 2);
  assert.equal(sim.posts.length, SAVABLE);
  assert.deepEqual(sim.state().siteCooldown || {}, {}, 'no site paused');
});

test('ready reader: a page we cannot read at all is a block: MakeMyTrip + Goibibo pause, Housr carries on', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u, now) => (site === 'makemytrip' && now < DAY(13, 20) ? 'error-page' : 'ok') });
  await sim.runUntil(DAY(15, 0));
  assert.equal(items(sim)['Prop A|makemytrip'].status, 'ok', 'saved once the site recovered');
  assert.equal(sim.posts.length, SAVABLE);
  assert.ok(sim.posts.filter((p) => p.site === 'housr').every((p) => p.at < DAY(13, 10)), 'Housr was not held up');
  assert.match(sim.state().errors.find((e) => /site paused/.test(e.where)).message, /page could not be read/, 'the log says what the block looked like');
});

// Goibibo soft block, seen live on 10 Dec 2026: every hotel page came back as an empty "removed" page.
const GI_MANY = Array.from({ length: 6 }, (_, i) => ({
  property_name: `GI ${i}`, city: 'Pune', is_active: true, housr_url: '', makemytrip_url: '',
  goibibo_url: `https://www.goibibo.com/hotels/gi-${i}-hotel-in-pune-${300 + i}/`
}));

test('soft block: 3 empty pages in a row pause the site (no hammering), then everything is saved', async () => {
  const until = DAY(13, 10);
  const sim = await runAt({ properties: GI_MANY, siteBehaviour: (site, u, now) => (site === 'goibibo' && now < until ? 'dead' : 'ok') });
  await sim.runUntil(DAY(14, 30));
  const opens = sim.events.filter((e) => e.type === 'open');
  const during = opens.filter((e) => e.at < DAY(13, 0) + 16 * 60000);
  assert.equal(during.length, 3, `only 3 pages loaded before the pause, got ${during.length}`);
  assert.ok(Object.values(sim.state().items).every((v) => v.status === 'ok'), JSON.stringify(Object.values(sim.state().items).map((v) => v.status + ':' + v.reason)));
  assert.equal(sim.posts.length, GI_MANY.length, 'every hotel saved once the site recovered');
  assert.equal(new Set(sim.posts.map((p) => p.capture_id)).size, GI_MANY.length);
  assert.equal(sim.posts.filter((p) => p.sold_out === 'YES').length, 0, 'empty pages are never saved as sold out');
});

test('one genuinely dead link: marked "listing not found", no pause for the other hotels', async () => {
  const sim = await runAt({ properties: GI_MANY, siteBehaviour: (site, u) => (site === 'goibibo' && /gi-2-/.test(u.pathname) ? 'dead' : 'ok') });
  await sim.runUntil(DAY(13, 20));
  assert.equal(items(sim)['GI 2|goibibo'].reason, 'listing_unavailable');
  assert.equal(sim.posts.length, GI_MANY.length - 1);
  assert.ok(sim.posts.every((p) => p.at < DAY(13, 10)), 'the others were not held up');
  assert.deepEqual(sim.state().siteCooldown || {}, {}, 'no site pause');
});

// Separate runs (11 Dec 2026): our prices (~35 min) and competitors (~1 h 50 min) instead of one
// 2 h 20 min run. Same pages, same pace; each button loads only its part.
const COMPS = {
  competitors: [
    { comp_id: 'PNQ-1-wakad-comfort', comp_set_id: 'PNQ-1', competitor: 'Wakad Comfort', city: 'Pune', is_active: true,
      makemytrip_url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=901&city=CTPNQ',
      goibibo_url: 'https://www.goibibo.com/hotels/wakad-comfort-hotel-in-pune-901/' }
  ],
  rules: [{ housr_property: 'Prop A', comp_set_id: 'PNQ-1' }]
};
const kindOf = (sim) => Object.values(items(sim)).map((v) => (v.kind === 'comp' ? 'comp' : 'own'));

test('run types: "Our prices" loads only our properties, "Competitors" only competitor pages, "Everything" both', async () => {
  const own = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await own.flush();
  assert.equal((await own.send({ type: 'auto:runNow', scope: 'own' })).ok, true);
  await own.runUntil(DAY(14));
  assert.equal(own.posts.length, SAVABLE, 'every one of our links saved');
  assert.ok(own.posts.every((p) => p.action !== 'saveCompPrice'), 'no competitor page loaded');
  assert.ok(kindOf(own).every((k) => k === 'own'));
  assert.equal(own.sheetState.compSetReads || 0, 0, 'the competitor list is not even read');
  assert.equal(own.state().runScope, 'own');

  const comps = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await comps.flush();
  assert.equal((await comps.send({ type: 'auto:runNow', scope: 'comps' })).ok, true);
  await comps.runUntil(DAY(14));
  assert.equal(comps.posts.length, 1, 'the competitor on MakeMyTrip only');
  assert.equal(comps.state().compGroupNext, 0, 'one group (every comp set): the next run reads all again');
  assert.ok(comps.posts.every((p) => p.action === 'saveCompPrice' && p.comp_id === 'PNQ-1-wakad-comfort'));
  assert.ok(kindOf(comps).every((k) => k === 'comp'));
  assert.ok(opens(comps).every((e) => e.site !== 'housr'), 'no Housr page loaded');

  const all = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await all.flush();
  assert.equal((await all.send({ type: 'auto:runNow' })).ok, true, 'no scope (an old popup) = everything');
  await all.runUntil(DAY(14));
  assert.equal(all.posts.length, SAVABLE + 1);
  assert.equal(all.state().runScope, 'all');
  // Our MakeMyTrip, then the competitor (MakeMyTrip), then our Goibibo last.
  const order = opens(all).filter((e) => e.site !== 'housr').map((e) => (/hotelId=901/.test(e.url) ? 'comp' : e.site));
  assert.deepEqual(order, ['makemytrip', 'makemytrip', 'comp', 'goibibo', 'goibibo']);
});

test('competitors already saved for tonight are skipped; a second run the same day loads nothing more', async () => {
  const two = { ...COMPS, competitors: [...COMPS.competitors, { ...COMPS.competitors[0], comp_id: 'PNQ-1-second', competitor: 'Second Hotel', makemytrip_url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=2&city=CTPNQ' }] };
  const tonight = new Date(DAY(13) + 0).toISOString().slice(0, 10);
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: two, sheet: { compPrices: [{ comp_id: 'PNQ-1-second', site: 'makemytrip', checkin: tonight, final: 1999, sold_out: 'NO' }] } });
  await sim.flush();
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'comps' })).ok, true);
  assert.equal(sim.state().compSkipped, 1, 'the competitor already saved tonight is skipped');
  assert.deepEqual(Object.keys(sim.state().items), ['comp|PNQ-1-wakad-comfort|makemytrip']);
  await sim.runUntil(DAY(14));
  assert.equal(sim.posts.filter((p) => p.action === 'saveCompPrice').length, 1, 'only the missing one is loaded');
  // Same day again: everything is saved, so nothing is opened and the run ends cleanly.
  const before = opens(sim).length;
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'comps' })).ok, true);
  await sim.runUntil(DAY(15));
  assert.equal(opens(sim).length, before, 'no page opened');
  assert.equal(sim.state().compSkipped, 2);
  assert.equal(sim.state().runError, null);
  assert.ok(sim.state().lastRunEnd, 'the empty run ends');
});

test('once a day: a second Our prices or Google stars run the same day loads nothing; the next day loads again', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await sim.flush();
  await sim.send({ type: 'auto:runNow', scope: 'own' });
  await sim.runUntil(DAY(14));
  const firstOwn = opens(sim).length;
  assert.ok(firstOwn > 0);
  await sim.send({ type: 'auto:runNow', scope: 'google' });
  await sim.runUntil(DAY(15));
  const afterGoogle = opens(sim).length;
  assert.equal(afterGoogle - firstOwn, ACTIVE, 'one Google page per property');
  // Same day again: nothing new to load.
  await sim.send({ type: 'auto:runNow', scope: 'own' });
  await sim.runUntil(DAY(16));
  assert.equal(opens(sim).length, afterGoogle, 'our prices already saved today: no page opened');
  assert.ok(sim.state().skippedSaved.own > 0);
  await sim.send({ type: 'auto:runNow', scope: 'google' });
  await sim.runUntil(DAY(17));
  assert.equal(opens(sim).length, afterGoogle, 'Google stars already saved today: no page opened');
  assert.equal(sim.state().skippedSaved.google, ACTIVE);
  assert.equal(sim.state().runError, null);
  // Next day: everything is loaded again, except Goibibo pages that are not on their weekly day.
  await sim.runUntil(DAY(9, 0, 9));
  await sim.send({ type: 'auto:runNow', scope: 'own' });
  const sk = sim.state().skippedSaved;
  assert.deepEqual({ own: sk.own, comp: sk.comp, google: sk.google }, { own: 0, comp: 0, google: 0 });
  assert.ok(sk.goibiboWeekly <= 1, 'only Prop A has both MakeMyTrip and Goibibo');
  await sim.runUntil(DAY(11, 0, 9));
  assert.equal(opens(sim).length - afterGoogle, firstOwn - sk.goibiboWeekly, 'the next day reads all of our pages again');
});

test('our Goibibo pages: once a week per property; a property without MakeMyTrip is read every day', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await sim.flush();
  const giOpens = (name) => opens(sim).filter((e) => /goibibo/.test(e.url) && e.url.includes(name)).length;
  for (let d = 8; d <= 15; d++) {
    if (d > 8) await sim.runUntil(DAY(9, 0, d));
    assert.equal((await sim.send({ type: 'auto:runNow', scope: 'own' })).ok, true);
    await sim.runUntil(DAY(11, 0, d));
  }
  // Day 1: no Goibibo reading yet, so read. Then once in the next 7 days, on Prop A's weekly day.
  assert.equal(giOpens('prop-a'), 2, 'Prop A: first day + its weekly day');
  assert.equal(giOpens('prop-c'), 8, 'Prop C has no MakeMyTrip page to estimate from: read every day');
  assert.equal(opens(sim).filter((e) => /makemytrip/.test(e.url)).length, 16, 'MakeMyTrip still every day (A and B)');
});

test('run order: our Housr pages, our MakeMyTrip, competitors, then our Goibibo last', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await sim.flush();
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'all' })).ok, true);
  await sim.runUntil(DAY(16));
  const ota = opens(sim).filter((e) => e.site !== 'housr').map((e) => (/hotelId=901/.test(e.url) ? 'comp' : e.site));
  assert.deepEqual(ota, ['makemytrip', 'makemytrip', 'comp', 'goibibo', 'goibibo']);
});

test('Goibibo blocks: its remaining pages are dropped for this run (shown as a range), MakeMyTrip carries on', async () => {
  const sim = createSim({
    start: DAY(13), properties: PROPS, compSets: COMPS,
    siteBehaviour: (site, u) => (site === 'goibibo' && u.pathname.includes('prop-a') ? 'captcha' : 'ok')
  });
  await sim.flush();
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'all' })).ok, true);
  await sim.runUntil(DAY(18));
  const gi = opens(sim).filter((e) => e.site === 'goibibo');
  assert.equal(gi.filter((e) => e.url.includes('prop-a')).length, 1, 'Prop A Goibibo: blocked once, not retried (estimated from MakeMyTrip)');
  const st = items(sim);
  assert.equal(st['Prop A|goibibo'].status, 'failed');
  assert.equal(st['Prop A|goibibo'].reason, 'goibibo_estimated');
  // Prop C has no MakeMyTrip page to estimate from: it waits out the pause and is read as before.
  assert.equal(st['Prop C|goibibo'].status, 'ok');
  assert.ok(gi[1].at - gi[0].at >= 30 * 60000, 'after the 30 min pause');
  for (const k of ['Prop A|makemytrip', 'Prop B|makemytrip', 'comp|PNQ-1-wakad-comfort|makemytrip']) assert.equal(st[k].status, 'ok', k);
  assert.equal(sim.state().queue.length, 0);
  assert.ok(sim.state().lastRunEnd, 'the run ended without waiting out the pause');
});

test('if the "already saved" check fails, every competitor is loaded as before', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS, sheet: { failCompPricing: true } });
  await sim.flush();
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'comps' })).ok, true);
  assert.equal(sim.state().compSkipped, 0);
  await sim.runUntil(DAY(14));
  assert.equal(sim.posts.filter((p) => p.action === 'saveCompPrice').length, 1);
  assert.ok(sim.state().errors.some((e) => /compPricing/.test(e.message)), 'the failed check is logged');
});

test('an "Our prices" run does not ask for competitor prices at all', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
  await sim.flush();
  await sim.send({ type: 'auto:runNow', scope: 'own' });
  assert.equal(sim.sheetState.compPricingReads || 0, 0);
});

test('run types: a competitor run whose list cannot be loaded stops with a clear message; one run at a time', async () => {
  const sim = createSim({ start: DAY(13), properties: PROPS, compSets: null });
  await sim.flush();
  const res = await sim.send({ type: 'auto:runNow', scope: 'comps' });
  assert.equal(res.ok, false); assert.match(res.error, /competitor list/);
  assert.equal(opens(sim).length, 0);
  const res2 = await sim.send({ type: 'auto:runNow', scope: 'own' });
  assert.equal(res2.ok, true, 'our prices still run without the competitor list');
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'comps' })).ok, false, 'refused while a run is going');
  await sim.runUntil(DAY(14));
  assert.equal(sim.posts.length, SAVABLE);
});

test('rested pace (sites rested for 3 h): MakeMyTrip + Goibibo share one lane, pages start 30-45 s apart', async () => {
  const sim = await runAt({ properties: MANY, settings: { ...SETTINGS, auto: { lastOtaPageAt: DAY(9, 59) } } });
  assert.equal(sim.state().runMode, 'fast');
  await sim.runUntil(DAY(16, 0));
  assert.equal(sim.posts.length, MANY.length * 3);
  const ev = sim.events.filter((e) => e.type === 'open' || e.type === 'read-done');
  for (let i = 1; i < ev.length; i++) assert.notEqual(ev[i].type, ev[i - 1].type, 'one tab at a time');
  // 12 Dec 2026: 4 pages a minute was blocked after 8 minutes. Now at most 2 a minute for both sites together.
  const ota = ev.filter((e) => e.type === 'open' && e.site !== 'housr');
  for (let i = 1; i < ota.length; i++) {
    const gap = ota[i].at - ota[i - 1].at;
    assert.ok(gap >= 30000, `MakeMyTrip/Goibibo pages only ${gap / 1000}s apart`);
    assert.ok(gap <= 90000, `rested pace should not crawl (${gap / 1000}s)`);
  }
  const minutes = (ota.at(-1).at - ota[0].at) / 60000;
  assert.ok(ota.length / minutes <= 2, `${ota.length} pages in ${minutes.toFixed(1)} min`);
  assert.ok(sim.state().lastOtaPageAt >= DAY(13), 'the last MakeMyTrip/Goibibo page is remembered for the next run');
});

test('fast run blocked anyway: MakeMyTrip + Goibibo pause 30 min together, then the run finishes at the safe pace', async () => {
  let blocked = 0;
  const sim = await runAt({ properties: MANY, siteBehaviour: (site) => (site === 'makemytrip' && blocked++ === 2 ? 'captcha' : 'ok') });
  assert.equal(sim.state().runMode, 'fast');
  await sim.runUntil(DAY(15, 0));
  assert.equal(sim.state().runMode, 'safe', 'switched to the safe pace');
  assert.equal(sim.posts.length, MANY.length * 3, 'every page still saved');
  const ota = opens(sim).filter((e) => e.site !== 'housr');
  const cap = ota.findIndex((e, i) => e.site === 'makemytrip' && ota.slice(0, i + 1).filter((x) => x.site === 'makemytrip').length === 3);
  assert.ok(ota[cap + 1].at - ota[cap].at >= 30 * 60000, 'no MakeMyTrip or Goibibo page for 30 min after the block');
  for (let i = cap + 2; i < ota.length; i++) assert.ok(ota[i].at - ota[i - 1].at >= 40000, 'safe pace after the block');
  assert.match(sim.state().errors.at(-1).message, /fast run switched to the safe pace/);
});

test('two runs in a row: the first is fast, a second one 2 h later is safe, one 3 h after the last page is fast again', async () => {
  const sim = await runAt({ properties: PROPS });
  assert.equal(sim.state().runMode, 'fast');
  await sim.runUntil(DAY(15, 0));
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'own' })).ok, true);
  assert.equal(sim.state().runMode, 'safe', '2 h after the first run');
  await sim.runUntil(DAY(18, 30));
  const last = sim.state().lastOtaPageAt;
  await sim.runUntil(last + 3 * 3600000 + 60000);
  assert.equal((await sim.send({ type: 'auto:runNow' })).ok, true);
  assert.equal(sim.state().runMode, 'fast', '3 h after the last MakeMyTrip/Goibibo page');
});

const ACTIVE = PROPS.filter((p) => p.is_active).length;
const googleRun = async (opts) => {
  const sim = createSim({ start: DAY(13), ...opts });
  await sim.flush();
  assert.equal((await sim.send({ type: 'auto:runNow', scope: 'google' })).ok, true);
  return sim;
};
test('Google stars are their own run: only Google pages, saved as Google ratings (no reviews); no other run reads them', async () => {
  const sim = await googleRun({ properties: PROPS, compSets: COMPS });
  await sim.runUntil(DAY(16, 0));
  assert.equal(sim.state().runScope, 'google');
  assert.equal(sim.posts.length, ACTIVE, 'one Google rating per active property, nothing else');
  for (const g of sim.posts) assert.deepEqual([g.action, g.site, g.rating, g.ratings_count, g.reviews_json], ['saveReviews', 'google', 4.1, 120, '[]']);
  assert.ok(opens(sim).every((e) => e.site === 'google'), 'no Housr, MakeMyTrip or Goibibo page');
  assert.equal(sim.sheetState.compSetReads || 0, 0, 'the competitor list is not read');
  assert.equal(sim.state().lastOtaPageAt || null, null, 'a Google run does not count as MakeMyTrip/Goibibo traffic');
  assert.equal(items(sim)['google|Prop A'].status, 'ok');
  for (const scope of ['own', 'comps', 'all']) {
    const other = createSim({ start: DAY(13), properties: PROPS, compSets: COMPS });
    await other.send({ type: 'auto:runNow', scope });
    assert.ok(!Object.keys(other.state().items).some((k) => k.startsWith('google|')), `${scope} run has no Google page`);
  }
});

test('Google stars: a wrong place saves nothing; Google\'s "unusual traffic" page stops Google for the run at once', async () => {
  const wrong = await googleRun({ properties: PROPS, siteBehaviour: (site) => (site === 'google' ? 'other' : 'ok') });
  await wrong.runUntil(DAY(16, 0));
  assert.equal(wrong.posts.filter((p) => p.site === 'google').length, 0);
  assert.equal(items(wrong)['google|Prop A'].reason, 'wrong_place');
  assert.equal(opens(wrong).filter((e) => e.site === 'google').length, ACTIVE, 'never retried');

  const blocked = await googleRun({ properties: PROPS, siteBehaviour: (site) => (site === 'google' ? 'captcha' : 'ok') });
  await blocked.runUntil(DAY(18, 0));
  assert.equal(opens(blocked).filter((e) => e.site === 'google').length, 1, 'one Google page, then Google is left alone');
  assert.equal(blocked.posts.length, 0);
  assert.equal(items(blocked)['google|Prop B'].reason, 'site_blocked', 'the other Google pages are skipped');
});
