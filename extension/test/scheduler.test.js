// Scheduler: min-heap, per-site pace, look-ahead, retries, and a whole run on a fake clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../scheduler.js');
const A = require('../auto_core.js');

const T = Date.UTC(2026, 11, 10, 5, 0);   // 10:30 AM IST (10 AM window)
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

test('gapMs / afterPage: Housr 3-5 s, MakeMyTrip uses the window gap, a block doubles it (at most x4)', () => {
  const am = A.policyAt(T), pm = A.policyAt(Date.UTC(2026, 11, 10, 8, 0));   // 10:30 AM and 1:30 PM IST
  for (let i = 0; i < 300; i++) {
    const h = S.gapMs('housr', am, {});
    assert.ok(h >= 3000 && h <= 5000, String(h));
    const m = S.gapMs('makemytrip', am, {});
    assert.ok(m >= 20000 && m <= 40000, String(m));
    const m1 = S.gapMs('makemytrip', pm, {});
    assert.ok(m1 >= 12000 && m1 <= 25000, String(m1));
  }
  let pace = {};
  pace = S.afterPage(pace, 'makemytrip', 1000, { blocked: true, policy: am, rand: 0 });
  assert.deepEqual(pace.makemytrip, { slowdown: 2, deadStreak: 0, readyAt: 1000 + 40000 });
  for (let i = 0; i < 5; i++) pace = S.afterPage(pace, 'makemytrip', 1000, { blocked: true, policy: am, rand: 0 });
  assert.equal(pace.makemytrip.slowdown, 4, 'capped');
  assert.equal(pace.makemytrip.readyAt, 1000 + 80000);
  pace = S.afterPage(pace, 'makemytrip', 5000, { policy: am, rand: 0 });
  assert.equal(pace.makemytrip.slowdown, 4, 'slowdown lasts for the run');
  const housr = S.afterPage({ housr: { slowdown: 4 } }, 'housr', 0, { policy: am, rand: 0 });
  assert.equal(housr.housr.readyAt, 3000, 'Housr gap is never slowed');
  const before = { makemytrip: { readyAt: 1, slowdown: 1 } };
  const after = S.afterPage(before, 'makemytrip', 1000, { policy: am, rand: 0 });
  assert.equal(after.makemytrip.readyAt, 21000);
  assert.equal(before.makemytrip.readyAt, 1, 'inputs are not mutated');
});

test('planNext: a busy site does not hold up the others', () => {
  const queue = [{ key: 'A|makemytrip', site: 'makemytrip' }, { key: 'A|goibibo', site: 'goibibo' }];
  const pace = { makemytrip: { readyAt: T + 30000 } };
  const p = S.planNext({ queue, pace, nowMs: T });
  assert.equal(p.next.key, 'A|goibibo'); assert.equal(p.fromQueue, true);
  const all = S.planNext({ queue, pace: { makemytrip: { readyAt: T + 30000 }, goibibo: { readyAt: T + 9000 } }, nowMs: T });
  assert.equal(all.next, null); assert.equal(all.readyAt, T + 9000, 'tells when the next page may load');
  assert.deepEqual(S.planNext({ queue: [], nowMs: T }), { next: null });
});

test('planNext: keeps queue order inside a site and never looks more than LOOKAHEAD items ahead', () => {
  const queue = [...q('makemytrip', S.LOOKAHEAD), { key: 'late|housr', site: 'housr' }];
  const busy = { makemytrip: { readyAt: T + 60000 } };
  const p = S.planNext({ queue, pace: busy, nowMs: T });
  assert.equal(p.next, null, 'the Housr page sits beyond the look-ahead');
  assert.equal(p.readyAt, T + 60000);
  assert.equal(S.planNext({ queue, nowMs: T }).next.key, 'makemytrip0|makemytrip', 'oldest item of the site first');
});

test('planNext: a paused site (after a block) does not use up the look-ahead', () => {
  const queue = [...q('makemytrip', 30), { key: 'late|goibibo', site: 'goibibo' }];
  const p = S.planNext({ queue, cooldowns: { makemytrip: T + 15 * 60000 }, nowMs: T });
  assert.equal(p.next.key, 'late|goibibo');
});

test('planNext: retries run when due and allowed, queue first on a tie, bigger backlog first', () => {
  const retries = [{ key: 'R|housr', site: 'housr', retryAt: T - 1 }, { key: 'R2|housr', site: 'housr', retryAt: T + 5 * 60000 }];
  const busy = { makemytrip: { readyAt: T + 60000 } };
  const r = S.planNext({ queue: [{ key: 'A|makemytrip', site: 'makemytrip' }], retries, pace: busy, nowMs: T });
  assert.equal(r.next.key, 'R|housr'); assert.equal(r.fromQueue, false);
  assert.equal(S.planNext({ queue: [], retries, nowMs: T, retriesAllowed: false }).next, null, 'switched off / outside a window');
  const future = S.planNext({ queue: [], retries: [retries[1]], nowMs: T });
  assert.equal(future.readyAt, T + 5 * 60000);
  const tie = S.planNext({ queue: [{ key: 'Q|housr', site: 'housr' }], retries: [retries[0]], nowMs: T });
  assert.equal(tie.next.key, 'Q|housr', 'run order first');
  const backlog = S.planNext({ queue: [{ key: 'g|goibibo', site: 'goibibo' }, ...q('makemytrip', 3)], nowMs: T });
  assert.equal(backlog.next.key, 'makemytrip0|makemytrip', 'the longest lane goes first');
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
    if (blocked) cooldowns = { ...cooldowns, [p.next.site]: now + A.SITE_COOLDOWN_MINUTES * 60000 };
    pace = S.afterPage(pace, p.next.site, now, { blocked, policy });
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

for (const [label, policy, minSpeedup] of [['10 AM', A.policyAt(T), 1.4], ['1 PM', A.policyAt(Date.UTC(2026, 11, 10, 8, 0)), 1.6]]) {
  test(`whole run (${label} pace): every page once, every site rests its full gap, Housr and its comps close together`, () => {
    const queue = realisticQueue();
    const workMs = 10000;
    const { starts, endMs } = simulate(queue, { workMs, policy });
    assert.equal(starts.length, queue.length);
    assert.equal(new Set(starts.map((s) => s.key)).size, queue.length, 'no page twice');
    // Pages never overlap (one tab at a time) ...
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i].at >= starts[i - 1].end);
    // ... and each site rests at least its minimum gap after its own previous page.
    const lastEnd = {};
    for (const s of starts) {
      const min = s.site === 'housr' ? S.HOUSR_GAP_MS[0] : policy.gapMinMs * (S.SITE_GAP_FACTOR[s.site] || 1);
      if (lastEnd[s.site] != null) assert.ok(s.at - lastEnd[s.site] >= min, `${s.site} rested only ${(s.at - lastEnd[s.site]) / 1000}s`);
      lastEnd[s.site] = s.end;
    }
    // Every comp page is read within 15 min of its Housr property (prices comparable in time).
    const housrAt = {};
    for (const s of starts) if (s.site === 'housr') housrAt[s.key.split('|')[0].slice(1)] = s.at;
    for (const s of starts) {
      const g = queue.find((x) => x.key === s.key).group;
      assert.ok(Math.abs(s.at - housrAt[g]) <= 15 * 60000, `${s.key} is ${Math.round(Math.abs(s.at - housrAt[g]) / 60000)} min from its Housr page`);
    }
    // Old loop: one global gap after every page, then the page itself (+ fixed 4 s settle + ~2.5 s save).
    const oldMs = queue.length * ((policy.gapMinMs + policy.gapMaxMs) / 2 + workMs + 4000 + 2500);
    assert.ok(oldMs / endMs >= minSpeedup, `speed-up ${(oldMs / endMs).toFixed(2)}x (old ${Math.round(oldMs / 60000)} min, new ${Math.round(endMs / 60000)} min)`);
    const est = S.estimateMs(queue, policy, workMs);
    assert.ok(Math.abs(est - endMs) <= 0.15 * endMs, `estimate ${Math.round(est / 60000)} min vs simulated ${Math.round(endMs / 60000)} min`);
  });
}

test('whole run with MakeMyTrip blocking twice: it pauses 15 min and slows down, the other sites carry on', () => {
  const queue = realisticQueue();
  const policy = A.policyAt(T);
  const blockKeys = new Set(['C0.1|makemytrip', 'C0.2|makemytrip']);
  const { starts } = simulate(queue, { policy, blockAt: (it) => blockKeys.has(it.key) });
  assert.equal(starts.length, queue.length, 'every page still gets its turn (the run retries blocked ones later)');
  const mmt = starts.filter((s) => s.site === 'makemytrip');
  const i1 = mmt.findIndex((s) => s.key === 'C0.1|makemytrip');
  const i2 = mmt.findIndex((s) => s.key === 'C0.2|makemytrip');
  assert.ok(mmt[i1 + 1].at - mmt[i1].end >= 15 * 60000, 'paused after the first block');
  assert.ok(mmt[i2 + 1].at - mmt[i2].end >= 15 * 60000, 'paused after the second block');
  for (let i = i2 + 1; i < mmt.length - 1; i++) {
    assert.ok(mmt[i + 1].at - mmt[i].end >= policy.gapMinMs * 4, 'x4 gap for the rest of the run');
  }
  const pause = [mmt[i1].end, mmt[i1].end + 15 * 60000];
  assert.ok(starts.filter((s) => s.site !== 'makemytrip' && s.at > pause[0] && s.at < pause[1]).length >= 10, 'Goibibo/Housr kept going during the pause');
});

test('Goibibo rests twice the window gap (its proven-safe rate); MakeMyTrip uses the window gap', () => {
  const pm = A.policyAt(Date.UTC(2026, 11, 10, 8, 0));
  for (let i = 0; i < 200; i++) {
    const g = S.gapMs('goibibo', pm, {});
    assert.ok(g >= 24000 && g <= 50000, String(g));
    const m = S.gapMs('makemytrip', pm, {});
    assert.ok(m >= 12000 && m <= 25000, String(m));
  }
  assert.equal(S.gapMs('goibibo', pm, { goibibo: { slowdown: 2 } }, 0), 12000 * 2 * 2, 'factor and slowdown multiply');
});

test('classifyResult: the 3rd "listing removed" page in a row on a site is a soft block', () => {
  const pm = A.policyAt(Date.UTC(2026, 11, 10, 8, 0));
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
  assert.equal(pace.goibibo.slowdown, 2);
  // A good page (or any other result) in between resets the streak; other sites are counted separately.
  let p2 = S.afterPage({}, 'goibibo', 0, { reason: 'listing_unavailable', policy: pm });
  p2 = S.afterPage(p2, 'makemytrip', 0, { reason: 'listing_unavailable', policy: pm });
  p2 = S.afterPage(p2, 'goibibo', 0, { reason: undefined, policy: pm });
  assert.equal(p2.goibibo.deadStreak, 0);
  assert.equal(p2.makemytrip.deadStreak, 1);
  assert.equal(S.classifyResult(p2, 'goibibo', dead).reason, 'listing_unavailable');
  const ok = { ok: true, action: 'saved' };
  assert.equal(S.classifyResult({ goibibo: { deadStreak: 9 } }, 'goibibo', ok), ok, 'other results pass through');
  assert.ok(A.BLOCK_REASONS.includes('soft_block') && !A.NO_RETRY_REASONS.includes('soft_block'));
});
