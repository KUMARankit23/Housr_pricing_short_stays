// Scheduler: min-heap, per-site pace, look-ahead, retries, and a whole run on a fake clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../scheduler.js');
const A = require('../auto_core.js');

const T = Date.UTC(2026, 11, 10, 5, 0);   // 10:30 AM IST
const RUN = A.policyAt(T, A.makeRunWindow(T));   // pace during a Run now run
const q = (site, n, prefix = site) => Array.from({ length: n }, (_, i) => ({ key: `${prefix}${i}|${site}`, site }));

test('MinHeap: pops in sorted order for random input, handles empty and duplicates', () => {
  const h = new S.MinHeap((a, b) => a - b);
  assert.equal(h.pop(), undefined); assert.equal(h.peek(), undefined); assert.equal(h.size, 0);
  let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const values = Array.from({ length: 2000 }, () => Math.floor(rnd() * 500));
  for (const v of values) h.push(v);
  assert.equal(h.size, 2000);
  const out = []; while (h.size) out.push(h.pop());
  assert.deepEqual(out, [...values].sort((a, b) => a - b));
});

test('gapMs / afterPage: Housr 3-5 s; MakeMyTrip and Goibibo share one lane and one gap', () => {
  const am = A.policyAt(T), pm = RUN;   // defaults (no run window) and a manual run
  for (let i = 0; i < 300; i++) {
    const h = S.gapMs('housr', am, {});
    assert.ok(h >= 3000 && h <= 5000, String(h));
    for (const site of ['makemytrip', 'goibibo']) {
      const g = S.gapMs(site, pm, {});
      assert.ok(g >= 40000 && g <= 60000, `${site} ${g}`);
      const d = S.gapMs(site, am, {});
      assert.ok(d >= 50000 && d <= 75000, `${site} ${d}`);
    }
  }
  assert.equal(S.laneOf('makemytrip'), 'ota'); assert.equal(S.laneOf('goibibo'), 'ota'); assert.equal(S.laneOf('housr'), 'housr');
  // The gap counts from the START of the page (fast pages are not packed tighter), at least MIN_REST_MS after its end.
  let pace = S.afterPage({}, 'makemytrip', 30000, { policy: pm, rand: 0, startMs: 10000 });
  assert.equal(pace.ota.readyAt, 10000 + 40000);
  assert.equal(S.planNext({ queue: [{ key: 'g|goibibo', site: 'goibibo' }], pace, nowMs: 45000 }).readyAt, 50000, 'Goibibo waits for the MakeMyTrip page');
  pace = S.afterPage({}, 'goibibo', 90000, { policy: pm, rand: 0, startMs: 10000 });
  assert.equal(pace.ota.readyAt, 90000 + S.MIN_REST_MS, 'a page slower than the gap still gets a short rest');
  assert.equal(S.afterPage({}, 'housr', 9000, { policy: pm, rand: 0, startMs: 1000 }).housr.readyAt, 12000, 'Housr counts from the end of its page');
  const before = { ota: { readyAt: 1, slowdown: 1 } };
  S.afterPage(before, 'makemytrip', 1000, { policy: am, rand: 0 });
  assert.equal(before.ota.readyAt, 1, 'inputs are not mutated');
});

test('afterPage: a block slows the lane x1.5 (at most x3) and counts it; 10 clean pages recover one step', () => {
  const pm = RUN;
  let pace = {};
  pace = S.afterPage(pace, 'goibibo', 1000, { blocked: true, policy: pm, rand: 0 });
  assert.equal(pace.ota.slowdown, 1.5); assert.equal(pace.ota.blocks, 1);
  assert.equal(S.blocksOf(pace, 'makemytrip'), 1, 'the block counts for the whole lane');
  assert.equal(pace.ota.readyAt, 1000 + 40000 * 1.5);
  for (let i = 0; i < 5; i++) pace = S.afterPage(pace, 'makemytrip', 1000, { blocked: true, policy: pm, rand: 0 });
  assert.equal(pace.ota.slowdown, 3, 'capped'); assert.equal(pace.ota.blocks, 6);
  for (let i = 0; i < 9; i++) pace = S.afterPage(pace, 'makemytrip', 1000, { policy: pm, rand: 0 });
  assert.equal(pace.ota.slowdown, 3, 'not yet');
  pace = S.afterPage(pace, 'goibibo', 1000, { policy: pm, rand: 0 });
  assert.equal(pace.ota.slowdown, 2, 'one step back after 10 clean pages');
  for (let i = 0; i < 20; i++) pace = S.afterPage(pace, 'goibibo', 1000, { policy: pm, rand: 0 });
  assert.equal(pace.ota.slowdown, 1, 'back to the normal pace');
  const housr = S.afterPage({ housr: { slowdown: 3 } }, 'housr', 0, { policy: pm, rand: 0 });
  assert.equal(housr.housr.readyAt, 3000, 'Housr gap is never slowed');
});

test('cooldownMinutes / dropLane: 30 min, then 45 min; the 3rd block ends the lane for the run', () => {
  assert.deepEqual([1, 2, 3, 9].map(S.cooldownMinutes), [30, 45, 45, 45]);
  assert.equal(S.MAX_BLOCKS_PER_RUN, 3);
  const queue = [{ key: 'a|housr', site: 'housr' }, { key: 'a|makemytrip', site: 'makemytrip' }, { key: 'b|goibibo', site: 'goibibo' }];
  const items = {
    'a|housr': { site: 'housr', status: 'pending' }, 'a|makemytrip': { site: 'makemytrip', status: 'pending' },
    'b|goibibo': { site: 'goibibo', status: 'pending' }, 'c|goibibo': { site: 'goibibo', status: 'retry', retryAt: 5 },
    'd|makemytrip': { site: 'makemytrip', status: 'ok', reason: 'saved' }
  };
  const out = S.dropLane(queue, items, 'ota', 'site_blocked');
  assert.deepEqual(out.queue.map((q) => q.key), ['a|housr']);
  assert.equal(out.items['a|makemytrip'].status, 'failed'); assert.equal(out.items['a|makemytrip'].reason, 'site_blocked');
  assert.equal(out.items['c|goibibo'].status, 'failed'); assert.equal(out.items['c|goibibo'].retryAt, null);
  assert.equal(out.items['d|makemytrip'], items['d|makemytrip'], 'saved pages stay saved');
  assert.equal(out.items['a|housr'].status, 'pending', 'Housr carries on');
  assert.equal(items['a|makemytrip'].status, 'pending', 'inputs are not mutated');
  // Cooldowns are kept per lane (and the old per-site key is still honoured).
  let c = A.updateCooldowns({}, 'goibibo', { ok: false, reason: 'captcha' }, 1000, { key: 'ota', minutes: 30 });
  assert.deepEqual(c, { ota: 1000 + 30 * 60000 });
  assert.equal(S.planNext({ queue: [{ key: 'x|makemytrip', site: 'makemytrip' }], cooldowns: c, nowMs: 2000 }).readyAt, 1000 + 30 * 60000);
  c = A.updateCooldowns(c, 'makemytrip', { ok: true }, 5000, { key: 'ota' });
  assert.deepEqual(c, {});
  assert.equal(S.planNext({ queue: [{ key: 'x|makemytrip', site: 'makemytrip' }], cooldowns: { makemytrip: 9000 }, nowMs: 2000 }).readyAt, 9000, 'legacy per-site pause');
});

test('planNext: a busy MakeMyTrip/Goibibo lane does not hold up Housr', () => {
  const queue = [{ key: 'A|makemytrip', site: 'makemytrip' }, { key: 'A|goibibo', site: 'goibibo' }, { key: 'A|housr', site: 'housr' }];
  const pace = { ota: { readyAt: T + 30000 } };
  const p = S.planNext({ queue, pace, nowMs: T });
  assert.equal(p.next.key, 'A|housr'); assert.equal(p.fromQueue, true);
  const all = S.planNext({ queue: queue.slice(0, 2), pace: { ota: { readyAt: T + 30000 } }, nowMs: T });
  assert.equal(all.next, null); assert.equal(all.readyAt, T + 30000, 'Goibibo waits for the shared lane too');
  assert.equal(S.planNext({ queue: queue.slice(0, 2), nowMs: T }).next.key, 'A|makemytrip', 'queue order inside the lane');
  assert.deepEqual(S.planNext({ queue: [], nowMs: T }), { next: null });
});

test('planNext: keeps queue order inside a lane and never looks more than LOOKAHEAD items ahead', () => {
  const queue = [...q('makemytrip', S.LOOKAHEAD), { key: 'late|housr', site: 'housr' }];
  const busy = { ota: { readyAt: T + 60000 } };
  const p = S.planNext({ queue, pace: busy, nowMs: T });
  assert.equal(p.next, null, 'the Housr page sits beyond the look-ahead');
  assert.equal(p.readyAt, T + 60000);
  assert.equal(S.planNext({ queue, nowMs: T }).next.key, 'makemytrip0|makemytrip', 'oldest item of the lane first');
});

test('planNext: a paused lane (after a block) does not use up the look-ahead', () => {
  const queue = [...q('makemytrip', 15), ...q('goibibo', 15), { key: 'late|housr', site: 'housr' }];
  const p = S.planNext({ queue, cooldowns: { ota: T + 30 * 60000 }, nowMs: T });
  assert.equal(p.next.key, 'late|housr');
});

test('planNext: retries run when due and allowed, queue first on a tie, bigger backlog first', () => {
  const retries = [{ key: 'R|housr', site: 'housr', retryAt: T - 1 }, { key: 'R2|housr', site: 'housr', retryAt: T + 5 * 60000 }];
  const busy = { ota: { readyAt: T + 60000 } };
  const r = S.planNext({ queue: [{ key: 'A|makemytrip', site: 'makemytrip' }], retries, pace: busy, nowMs: T });
  assert.equal(r.next.key, 'R|housr'); assert.equal(r.fromQueue, false);
  assert.equal(S.planNext({ queue: [], retries, nowMs: T, retriesAllowed: false }).next, null, 'switched off / outside a window');
  const future = S.planNext({ queue: [], retries: [retries[1]], nowMs: T });
  assert.equal(future.readyAt, T + 5 * 60000);
  const tie = S.planNext({ queue: [{ key: 'Q|housr', site: 'housr' }], retries: [retries[0]], nowMs: T });
  assert.equal(tie.next.key, 'Q|housr', 'run order first');
  const backlog = S.planNext({ queue: [{ key: 'h|housr', site: 'housr' }, { key: 'g|goibibo', site: 'goibibo' }, ...q('makemytrip', 3)], nowMs: T });
  assert.equal(backlog.next.key, 'g|goibibo', 'the longest lane goes first, in queue order');
});

/** Run a whole queue through planNext on a fake clock, like background.js does. */
function simulate(queue, { workMs = 10000, policy = A.policyAt(T), blockAt = () => false } = {}) {
  let now = T, pace = {}, cooldowns = {};
  const pending = [...queue], starts = [];
  for (let guard = 0; pending.length && guard < 100000; guard++) {
    const p = S.planNext({ queue: pending, pace, cooldowns, nowMs: now });
    if (!p.next) { now = p.readyAt; continue; }
    const start = now;
    now += workMs;
    const blocked = !!blockAt(p.next, start);
    pace = S.afterPage(pace, p.next.site, now, { blocked, policy, startMs: start });
    if (blocked) cooldowns = { ...cooldowns, [S.laneOf(p.next.site)]: now + S.cooldownMinutes(S.blocksOf(pace, p.next.site)) * 60000 };
    starts.push({ key: p.next.key, site: p.next.site, at: start, end: now });
    pending.splice(pending.indexOf(p.next), 1);
  }
  return { starts, endMs: now - T };
}

/** Today's live run shape: each Housr property (3 pages) followed by its comp set (MMT + Goibibo per competitor). */
function realisticQueue() {
  const out = [];
  for (let p = 0; p < 22; p++) {
    out.push({ key: `P${p}|housr`, site: 'housr', group: p });
    if (p < 21) out.push({ key: `P${p}|makemytrip`, site: 'makemytrip', group: p }, { key: `P${p}|goibibo`, site: 'goibibo', group: p });
    const comps = p < 13 ? 5 : 0;
    for (let c = 0; c < comps; c++) out.push({ key: `C${p}.${c}|makemytrip`, site: 'makemytrip', group: p }, { key: `C${p}.${c}|goibibo`, site: 'goibibo', group: p });
  }
  return out;
}

for (const [label, policy, closeMin] of [['default', A.policyAt(T), 20], ['manual run', RUN, 18]]) {
  test(`whole run (${label} pace): every page once, MakeMyTrip/Goibibo pages start a full gap apart, Housr and its comps close together`, () => {
    const queue = realisticQueue();
    const workMs = 10000;
    const { starts, endMs } = simulate(queue, { workMs, policy });
    assert.equal(starts.length, queue.length);
    assert.equal(new Set(starts.map((s) => s.key)).size, queue.length, 'no page twice');
    // Pages never overlap (one tab at a time) ...
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i].at >= starts[i - 1].end);
    // ... MakeMyTrip and Goibibo pages start at least the policy gap apart, whichever site ...
    const ota = starts.filter((s) => s.site !== 'housr');
    for (let i = 1; i < ota.length; i++) assert.ok(ota[i].at - ota[i - 1].at >= policy.gapMinMs, `OTA pages ${(ota[i].at - ota[i - 1].at) / 1000}s apart`);
    for (const s of ota) assert.ok(ota.filter((x) => x.at >= s.at && x.at < s.at + 10 * 60000).length <= 15, 'at most 15 per 10 min');
    // ... and Housr rests at least 3 s after its own page.
    const h = starts.filter((s) => s.site === 'housr');
    for (let i = 1; i < h.length; i++) assert.ok(h[i].at - h[i - 1].end >= S.HOUSR_GAP_MS[0]);
    // Every comp page is read within 18 min (20 at the slower default pace) of its Housr property.
    const housrAt = {};
    for (const s of starts) if (s.site === 'housr') housrAt[s.key.split('|')[0].slice(1)] = s.at;
    for (const s of starts) {
      const g = queue.find((x) => x.key === s.key).group;
      assert.ok(Math.abs(s.at - housrAt[g]) <= closeMin * 60000, `${s.key} is ${Math.round(Math.abs(s.at - housrAt[g]) / 60000)} min from its Housr page`);
    }
    // The run lasts as long as the MakeMyTrip/Goibibo lane: Housr pages fit in its rests.
    const lane = ota.length * (policy.gapMinMs + policy.gapMaxMs) / 2;
    assert.ok(endMs <= lane * 1.1, `run ${Math.round(endMs / 60000)} min, lane ${Math.round(lane / 60000)} min`);
    const est = S.estimateMs(queue, policy, workMs);
    assert.ok(Math.abs(est - endMs) <= 0.25 * endMs, `estimate ${Math.round(est / 60000)} min vs simulated ${Math.round(endMs / 60000)} min`);
  });
}

test('whole run with MakeMyTrip blocking twice: MakeMyTrip AND Goibibo pause 30 then 45 min, slow down, then recover', () => {
  const queue = realisticQueue();
  const policy = RUN;
  const blockKeys = new Set(['C0.1|makemytrip', 'C0.2|makemytrip']);
  const { starts } = simulate(queue, { policy, blockAt: (it) => blockKeys.has(it.key) });
  assert.equal(starts.length, queue.length, 'every page still gets its turn');
  const ota = starts.filter((s) => s.site !== 'housr');
  const i1 = ota.findIndex((s) => s.key === 'C0.1|makemytrip');
  const i2 = ota.findIndex((s) => s.key === 'C0.2|makemytrip');
  assert.ok(ota[i1 + 1].at - ota[i1].end >= 30 * 60000, 'no MakeMyTrip or Goibibo page for 30 min after the first block');
  assert.ok(ota[i2 + 1].at - ota[i2].end >= 45 * 60000, '45 min after the second');
  assert.ok(ota[i2 + 2].at - ota[i2 + 1].at >= policy.gapMinMs * 2.25, 'slower after two blocks');
  const late = ota.slice(-5);
  for (let i = 1; i < late.length; i++) assert.ok(late[i].at - late[i - 1].at < policy.gapMaxMs * 1.5, 'back to (nearly) normal pace by the end');
});

test('classifyResult: the 3rd "listing removed" page in a row on a site is a soft block; a known dead link never is', () => {
  const pm = RUN;
  const dead = { ok: false, reason: 'listing_unavailable' };
  let pace = {};
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const r = S.classifyResult(pace, 'goibibo', dead);
    seen.push(r.reason);
    const blocked = A.BLOCK_REASONS.includes(r.reason);
    pace = S.afterPage(pace, 'goibibo', 1000 * i, { blocked, reason: r.reason, policy: pm });
  }
  assert.deepEqual(seen, ['listing_unavailable', 'listing_unavailable', 'soft_block', 'listing_unavailable'], 'streak restarts after the block');
  assert.equal(pace.ota.slowdown, 1.5);
  // A good page (or any other result) in between resets the streak; sites are counted separately.
  let p2 = S.afterPage({}, 'goibibo', 0, { reason: 'listing_unavailable', policy: pm });
  p2 = S.afterPage(p2, 'makemytrip', 0, { reason: 'listing_unavailable', policy: pm });
  p2 = S.afterPage(p2, 'goibibo', 0, { reason: undefined, policy: pm });
  assert.equal(p2.goibibo.deadStreak, 0);
  assert.equal(p2.makemytrip.deadStreak, 1);
  assert.equal(S.classifyResult(p2, 'goibibo', dead).reason, 'listing_unavailable');
  // A link already found dead earlier in this run (its retry) is a dead link, not a block.
  assert.equal(S.classifyResult({ goibibo: { deadStreak: 2 } }, 'goibibo', dead, { knownDead: true }).reason, 'listing_unavailable');
  const ok = { ok: true, action: 'saved' };
  assert.equal(S.classifyResult({ goibibo: { deadStreak: 9 } }, 'goibibo', ok), ok, 'other results pass through');
  assert.ok(A.BLOCK_REASONS.includes('soft_block') && !A.NO_RETRY_REASONS.includes('soft_block'));
});
