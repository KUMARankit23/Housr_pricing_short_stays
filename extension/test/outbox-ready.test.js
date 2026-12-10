// Outbox (background saving) and the in-page "ready and quiet" reader.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const A = require('../auto_core.js');

const NOW = Date.UTC(2026, 11, 10, 5, 0);   // 10:30 AM IST
const RUN = 111;
const price = { id: 'cap1', payload: { property: 'X', sold_out: 'NO' }, bestEffort: false };
const reviews = { id: 'cap1|reviews', payload: { kind: 'reviews' }, bestEffort: true };

test('outboxAdd: oldest first, same id replaced (never two rows for one capture)', () => {
  let ob = A.outboxAdd([], [price, reviews], { key: 'X|housr', runId: RUN, nowMs: NOW });
  assert.deepEqual(ob.map((e) => e.id), ['cap1', 'cap1|reviews']);
  assert.deepEqual(ob[0], { id: 'cap1', key: 'X|housr', runId: RUN, payload: price.payload, bestEffort: false, attempts: 0, nextAt: NOW, queuedAt: NOW });
  ob = A.outboxAdd(ob, [{ ...price, payload: { v: 2 } }], { key: 'X|housr', runId: RUN, nowMs: NOW + 5 });
  assert.equal(ob.length, 2);
  assert.deepEqual(ob.find((e) => e.id === 'cap1').payload, { v: 2 });
  assert.equal(A.outboxNext(ob, NOW).id, 'cap1|reviews', 'oldest first');
  assert.equal(A.outboxNext([], NOW), null);
  assert.equal(A.outboxOverdue(ob, NOW + 1000), false);
  assert.equal(A.outboxOverdue(ob, NOW + A.OUTBOX_MAX_DELAY_MS), true);
});

test('outboxAfterSend: saved -> removed; network error -> back off and retry; rejected -> finished', () => {
  const ob = A.outboxAdd([], [price, reviews], { key: 'X|housr', runId: RUN, nowMs: NOW });
  const ok = A.outboxAfterSend(ob, 'cap1', { ok: true, action: 'appended' }, NOW);
  assert.deepEqual(ok.outbox.map((e) => e.id), ['cap1|reviews']);
  assert.equal(ok.done.ok, true); assert.equal(ok.done.action, 'appended');

  let cur = ob, t = NOW;
  for (let i = 1; i < A.OUTBOX_MAX_ATTEMPTS; i++) {
    const r = A.outboxAfterSend(cur, 'cap1', { ok: false, reason: 'save_failed', transient: true }, t);
    assert.equal(r.done, null, `attempt ${i} waits for another try`);
    const e = r.outbox.find((x) => x.id === 'cap1');
    assert.equal(e.attempts, i);
    assert.ok(e.nextAt > t, 'backs off');
    assert.equal(A.outboxNext(r.outbox.filter((x) => x.id === 'cap1'), t), null, 'not due yet');
    cur = r.outbox; t = e.nextAt;
  }
  const last = A.outboxAfterSend(cur, 'cap1', { ok: false, reason: 'save_failed', transient: true }, t);
  assert.equal(last.done.ok, false, 'gives up after OUTBOX_MAX_ATTEMPTS');
  assert.equal(last.outbox.length, 0, 'its reviews row goes with it');

  const rejected = A.outboxAfterSend(ob, 'cap1', { ok: false, reason: 'save_failed' }, NOW);
  assert.equal(rejected.done.ok, false, 'a rejection is not retried by the outbox');
  const rev = A.outboxAfterSend(ob, 'cap1|reviews', { ok: false, reason: 'save_failed', transient: true }, NOW);
  assert.equal(rev.done.ok, false, 'reviews are best-effort: one try');
  assert.deepEqual(rev.outbox.map((e) => e.id), ['cap1']);
  const missing = A.outboxAfterSend(ob, 'nope', { ok: true }, NOW);
  assert.equal(missing.outbox, ob); assert.equal(missing.done, null);
});

test('applySaveResult: updates only the current run; a failed save becomes a normal retry', () => {
  const item = { property: 'X', site: 'housr', url: 'u', status: 'ok', reason: 'saved', attempts: 1, checkin: '2026-12-10' };
  const state = { items: { 'X|housr': item }, lastRunStart: RUN, runWindow: A.makeRunWindow(NOW - 60000) };
  const entry = { id: 'cap1', key: 'X|housr', runId: RUN, bestEffort: false };
  assert.equal(A.applySaveResult(state, null, NOW), state.items);
  assert.equal(A.applySaveResult(state, { entry: { ...entry, runId: 1 }, ok: false }, NOW), state.items, 'older run: untouched');
  assert.equal(A.applySaveResult(state, { entry: { ...entry, bestEffort: true }, ok: false }, NOW), state.items, 'reviews never change the item');
  assert.equal(A.applySaveResult(state, { entry: { ...entry, key: 'gone' }, ok: false }, NOW), state.items);
  assert.equal(A.applySaveResult(state, { entry, ok: true, action: 'appended' }, NOW)['X|housr'].reason, 'appended');
  const failed = A.applySaveResult(state, { entry, ok: false }, NOW)['X|housr'];
  assert.equal(failed.status, 'retry'); assert.equal(failed.reason, 'save_failed');
  assert.equal(failed.attempts, 1, 'the failed save replaces the capture as that attempt');
  assert.equal(failed.checkin, '2026-12-10');
  assert.equal(failed.retryAt, NOW + 10 * 60000, 'manual-run retry policy');
  const off = A.applySaveResult({ ...state, runWindow: null }, { entry, ok: false }, NOW)['X|housr'];
  assert.equal(off.status, 'failed', 'no retries without an open run window');
  const stopped = A.applySaveResult({ ...state, runWindow: { ...state.runWindow, endMs: NOW } }, { entry, ok: false }, NOW)['X|housr'];
  assert.equal(stopped.status, 'failed', 'no retries after Stop run');
});

test('postCapture marks network failures as transient and sheet rejections as final', async () => {
  const quick = { backoff: [0, 0, 0], sleep: async () => {} };
  const down = await A.postCapture(async () => { throw new Error('ECONNRESET'); }, 'https://x', {}, quick);
  assert.deepEqual(down, { ok: false, reason: 'save_failed', transient: true });
  const no = await A.postCapture(async () => ({ ok: true, status: 200, text: async () => '{"ok":false}' }), 'https://x', {}, quick);
  assert.deepEqual(no, { ok: false, reason: 'save_failed' }, 'rejected by the sheet: not transient');
});

// ---------------------------------------------------------------------------
// readWhenReady runs inside the hotel page. Drive it with a fake DOM and a fake clock.
// ---------------------------------------------------------------------------
function page({ textAt, h1At = () => '', title = 'Hotel' }) {
  let now = 0; const timers = [];
  let observer = null;
  const ctx = vm.createContext({
    Date: { now: () => now }, Promise, RegExp,
    setInterval: (fn, ms) => { const t = { fn, ms, at: now + ms }; timers.push(t); return t; },
    clearInterval: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
    MutationObserver: class { constructor(cb) { observer = cb; } observe() {} disconnect() { observer = null; } },
    document: { get title() { return title; }, querySelector: () => ({ innerText: h1At(now) }), get body() { return { innerText: textAt(now) }; }, documentElement: {} }
  });
  const fn = vm.runInContext('(' + A.readWhenReady.toString() + ')', ctx);
  return {
    async run(opts, mutateAt = []) {
      let result; fn(opts).then((r) => { result = r; });
      for (let guard = 0; guard < 10000 && !result; guard++) {
        const t = timers.reduce((a, x) => (!a || x.at < a.at ? x : a), null);
        if (!t) break;
        now = t.at; t.at += t.ms;
        if (observer && mutateAt.some((m) => m <= now && m > now - t.ms)) observer();
        t.fn();
        await null; await null;
      }
      await null;
      return { result, timersLeft: timers.length };
    }
  };
}
const OTA = A.readyOptions('goibibo');
const PRICE = 'Housr Wakad\n1,762\n+ 232 taxes & fees\nPer Night\nSELECT ROOM\n';

test('readWhenReady: reads as soon as the price is there and the page is quiet', async () => {
  const { result, timersLeft } = await page({ textAt: (t) => (t >= 2000 ? PRICE : 'Loading'), h1At: (t) => (t >= 2000 ? 'Housr Wakad' : '') }).run(OTA);
  assert.equal(result.state, 'ready');
  assert.ok(result.waitedMs >= 2000 && result.waitedMs <= 2000 + A.READY_QUIET_MS + 300, String(result.waitedMs));
  assert.equal(result.text, PRICE); assert.equal(result.h1, 'Housr Wakad');
  assert.equal(timersLeft, 0, 'stops its timer');
});

test('readWhenReady: waits while the page is still changing, but not past READY_SETTLE_MAX_MS', async () => {
  const p = page({ textAt: () => PRICE, h1At: () => 'Housr Wakad' });
  const quietAfter3s = await p.run(OTA, [600, 1200, 1800, 2400, 3000]);
  assert.equal(quietAfter3s.result.state, 'ready');
  assert.ok(quietAfter3s.result.waitedMs >= 3000 + A.READY_QUIET_MS - 300, String(quietAfter3s.result.waitedMs));
  const neverQuiet = await page({ textAt: () => PRICE, h1At: () => 'Housr Wakad' }).run(OTA, Array.from({ length: 200 }, (_, i) => i * 300));
  assert.equal(neverQuiet.result.state, 'ready');
  assert.ok(neverQuiet.result.waitedMs <= A.READY_SETTLE_MAX_MS + 300, String(neverQuiet.result.waitedMs));
});

test('readWhenReady: OTA page needs the hotel name; Housr does not', async () => {
  const noName = await page({ textAt: () => PRICE }).run(OTA);
  assert.equal(noName.result.state, 'timeout');
  assert.ok(noName.result.waitedMs >= A.PRICE_WAIT_MS);
  const housr = await page({ textAt: () => 'Standard\n₹1,100.00\nTotal for stay\n₹1,155.00\nSelect Room\n' }).run(A.readyOptions('housr'));
  assert.equal(housr.result.state, 'ready');
});

test('readWhenReady: sold out is ready; captcha and bare "200-OK" end at once; blank times out', async () => {
  const sold = await page({ textAt: () => 'Atara\nThis Property is Sold Out', h1At: () => 'Atara' }).run(OTA);
  assert.equal(sold.result.state, 'ready');
  const cap = await page({ textAt: () => 'Please verify you are a human. Press & Hold' }).run(OTA);
  assert.equal(cap.result.state, 'blocked'); assert.ok(cap.result.waitedMs < 1000);
  const bare = await page({ textAt: () => '200-OK' }).run(OTA);
  assert.equal(bare.result.state, 'blocked'); assert.ok(bare.result.waitedMs <= 3300);
  const blank = await page({ textAt: () => 'Loading...' }).run(OTA);
  assert.equal(blank.result.state, 'timeout'); assert.equal(blank.timersLeft, 0);
});

test('readWhenReady is self-contained (it is injected into the page with no access to this file)', () => {
  const src = A.readWhenReady.toString();
  assert.doesNotMatch(src, /\bA\.|AutoCore|Parse\.|Scheduler/);
  const opts = A.readyOptions('makemytrip');
  assert.deepEqual(JSON.parse(JSON.stringify(opts)), opts, 'options survive structured cloning');
  assert.ok(new RegExp(opts.readySrc, opts.readyFlags).test('₹ 1,588\n+ ₹ 192 taxes & fees\nBOOK THIS NOW'));
});
