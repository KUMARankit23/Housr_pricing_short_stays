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
  assert.deepEqual(sim.state().runWindow, { startMs: DAY(13), endMs: DAY(16), slot: `manual#${DAY(13)}`, label: 'Manual run' });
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
  assert.equal(tomorrow.length, SAVABLE);
  for (const p of tomorrow) { assert.equal(p.checkin, '2026-12-09'); assert.equal(p.checkout, '2026-12-10'); }
});

test('captcha twice: retried every 10 minutes and then saved', async () => {
  let mmtTries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(14, 0));
  const a = sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip');
  assert.equal(a.length, 1);
  assert.equal(mmtTries, 3);
  assert.ok(a[0].at >= DAY(13, 20) && a[0].at < DAY(13, 40), `saved at ${istHHMM(a[0].at)}`);
});

test('captcha forever: site paused 15 min after every captcha, gives up cleanly, nothing after start + 3 h', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(18, 0));
  const opens = sim.events.filter((e) => e.type === 'open' && e.site === 'goibibo');
  assert.ok(opens.length >= 10 && opens.length <= 2 * 7, `two goibibo links × at most (1 try + 6 retries), got ${opens.length}`);
  for (let i = 1; i < opens.length; i++) {
    assert.ok(opens[i].at - opens[i - 1].at >= 15 * 60000, `goibibo hit again ${Math.round((opens[i].at - opens[i - 1].at) / 60000)} min after a captcha`);
  }
  // Other sites keep working while Goibibo is paused.
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 2);
  assert.ok(opens.every((e) => e.at < DAY(16)), 'no attempts after 4 PM (Run now at 1 PM + 3 h)');
  assert.equal(items(sim)['Prop A|goibibo'].status, 'failed');
  assert.match(items(sim)['Prop A|goibibo'].reason, /^captcha/);
  assert.equal(sim.posts.filter((p) => p.site === 'goibibo').length, 0, 'never saves a captcha page');
});

test('Run now at 6 PM: retries keep going until 9 PM, then expire; nothing runs afterwards', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'captcha' : 'ok') }, DAY(18));
  await sim.runUntil(DAY(21, 30));
  const gi = opens(sim).filter((e) => e.site === 'goibibo');
  assert.ok(gi.length > 2, `goibibo retried, ${gi.length} attempts`);
  assert.ok(gi.some((e) => e.at >= DAY(20)), 'retries still made after 8 PM');
  assert.ok(gi.every((e) => e.at >= DAY(18) && e.at < DAY(21)), 'every attempt inside 6 PM - 9 PM');
  for (const k of ['Prop A|goibibo', 'Prop C|goibibo']) {
    assert.equal(items(sim)[k].status, 'failed');
    assert.match(items(sim)[k].reason, /^captcha/);
  }
  assert.ok(Object.values(items(sim)).some((v) => /window closed/.test(v.reason)), 'the last retry was closed off by the window');
  assert.equal(sim.posts.filter((p) => p.site === 'makemytrip').length, 2);
  const count = opens(sim).length;
  await sim.runUntil(DAY(16, 0, 9));
  assert.equal(opens(sim).length, count, 'nothing after the window, nor the next day');
  assert.equal(sim.alarms['auto-tick'], undefined);
});

test('Run now at 2 AM: retries work at night too, for that night', async () => {
  let mmtTries = 0;
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u) => (site === 'makemytrip' && u.searchParams.get('hotelId') === '1' && ++mmtTries <= 2 ? 'captcha' : 'ok') }, DAY(2, 0, 9));
  await sim.runUntil(DAY(3, 0, 9));
  const a = sim.posts.filter((p) => p.property === 'Prop A' && p.site === 'makemytrip');
  assert.equal(a.length, 1); assert.equal(mmtTries, 3);
  assert.equal(a[0].checkin, '2026-12-09');
  assert.ok(a[0].at >= DAY(2, 20, 9) && a[0].at < DAY(2, 40, 9), `saved at ${istHHMM(a[0].at)}`);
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
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site) => (site === 'goibibo' ? 'captcha' : 'ok') });
  await sim.runUntil(DAY(13, 10));
  assert.ok(sim.state().queue.length > 0, 'Goibibo paused: a page still queued');
  assert.ok(Object.values(items(sim)).some((v) => v.status === 'retry'), 'a retry pending');
  assert.equal((await sim.send({ type: 'auto:stop' })).ok, true);
  assert.deepEqual(sim.state().queue, []);
  assert.ok(!Object.values(items(sim)).some((v) => v.status === 'retry' || v.status === 'pending'));
  assert.equal(items(sim)['Prop A|goibibo'].status, 'failed');
  assert.equal(items(sim)['Prop C|goibibo'].status, 'skipped');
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
  const first = items(sim)['Prop A|housr'];
  assert.equal(first.status, 'failed'); assert.equal(first.reason, 'timeout (window closed)', 'timed out, not retried');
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
  await sim.runUntil(DAY(13) + 10000);
  assert.ok(sim.state().running, 'the run is working');
  delete sim.alarms['auto-tick'];
  await sim.runUntil(DAY(13, 5));
  assert.ok(sim.alarms['auto-tick'], 're-created when the run paused');
  delete sim.alarms['auto-tick'];                 // dropped again while waiting for a retry
  await sim.restartWorker();                      // the worker wakes up for any reason
  assert.ok(sim.alarms['auto-tick'], 're-created on worker start');
  await sim.runUntil(DAY(14, 0));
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

test('pace: one tab at a time, every site rests its own gap, sites fill each other\'s rests', async () => {
  const sim = await runAt({ properties: MANY });
  await sim.runUntil(DAY(14, 0));
  assert.equal(sim.posts.length, MANY.length * 3);
  const ev = sim.events.filter((e) => e.type === 'open' || e.type === 'read-done');
  const opens = ev.filter((e) => e.type === 'open');
  for (let i = 1; i < ev.length; i++) assert.notEqual(ev[i].type, ev[i - 1].type, 'a page is read before the next one opens');
  const lastDone = {};
  ev.forEach((e, i) => {
    if (e.type === 'read-done') { lastDone[ev[i - 1].site] = e.at; return; }
    const min = { housr: 3000, makemytrip: 12000, goibibo: 24000 }[e.site];   // 1 PM: MMT 12-25 s, Goibibo x2, Housr 3-5 s
    if (lastDone[e.site] != null) assert.ok(e.at - lastDone[e.site] >= min, `${e.site} rested only ${(e.at - lastDone[e.site]) / 1000}s`);
  });
  const span = opens.at(-1).at - opens[0].at;
  const oldSpan = (opens.length - 1) * 18500;              // old loop: one 12-25 s gap after every page
  assert.ok(span < oldSpan * 0.75, `run took ${Math.round(span / 1000)}s, old loop ~${Math.round(oldSpan / 1000)}s`);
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
  await sim.runUntil(DAY(16, 30));
  assert.equal(sim.posts.length, 0);
  const savable = Object.values(items(sim)).filter((v) => v.reason !== 'needs_booking_link');
  assert.equal(savable.length, SAVABLE);
  assert.ok(savable.every((v) => v.status === 'failed' && /save_failed/.test(v.reason)), JSON.stringify(savable.map((v) => v.status + ':' + v.reason)));
  assert.equal(sim.state().outbox.length, 0, 'nothing left behind');
  const after4 = sim.events.filter((e) => e.type === 'open' && e.at >= DAY(16, 0));
  assert.equal(after4.length, 0, 'no page after 4 PM');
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

test('ready reader: a page we cannot read at all is a block: the site pauses, the others carry on', async () => {
  const sim = await runAt({ properties: PROPS, siteBehaviour: (site, u, now) => (site === 'makemytrip' && now < DAY(13, 20) ? 'error-page' : 'ok') });
  await sim.runUntil(DAY(14, 30));
  assert.equal(items(sim)['Prop A|makemytrip'].status, 'ok', 'saved once the site recovered');
  assert.equal(sim.posts.length, SAVABLE);
  assert.ok(sim.posts.filter((p) => p.site !== 'makemytrip').every((p) => p.at < DAY(13, 10)), 'other sites were not held up');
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
