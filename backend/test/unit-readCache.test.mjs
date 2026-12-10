import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createReadCache, cacheKey } from '../lib/readCache.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('cacheKey', () => {
  test('param order and undefined values do not matter; values do', () => {
    assert.equal(cacheKey('pricing', { a: 1, b: 2 }), cacheKey('pricing', { b: 2, a: 1, c: undefined }));
    assert.notEqual(cacheKey('pricing', { a: 1 }), cacheKey('pricing', { a: '1' }));
    assert.notEqual(cacheKey('pricing', {}), cacheKey('trends', {}));
    assert.equal(cacheKey('x'), cacheKey('x', {}));
    assert.equal(cacheKey('x', null), cacheKey('x', {}));
  });

  test('no collisions from separator characters', () => {
    assert.notEqual(cacheKey('a', { 'b:c': 'd' }), cacheKey('a', { b: 'c:d' }));
    assert.notEqual(cacheKey('a|b', {}), cacheKey('a', { '|b': undefined, b: '' }));
  });
});

describe('createReadCache', () => {
  test('hit within TTL; after TTL a quick refresh is served; after the stale window it is a plain miss', async () => {
    const clock = { now: 0 };
    const cache = createReadCache({ ttlMs: 60_000, staleMs: 30 * 60_000, now: () => clock.now });
    let loads = 0;
    const loader = async () => ++loads;
    const seen = [];
    assert.equal(await cache.get('a', {}, loader, s => seen.push(s)), 1);
    clock.now = 59_999;
    assert.equal(await cache.get('a', {}, loader, s => seen.push(s)), 1);
    clock.now = 60_000;
    assert.equal(await cache.get('a', {}, loader, s => seen.push(s)), 2, 'stale entry refreshed in time: the new value');
    clock.now = 60_000 + 60_000 + 30 * 60_000;
    assert.equal(await cache.get('a', {}, loader, s => seen.push(s)), 3);
    assert.deepEqual(seen, ['miss', 'hit', 'refreshed', 'miss']);
    assert.deepEqual({ hits: cache.stats.hits, misses: cache.stats.misses, refreshed: cache.stats.refreshed }, { hits: 1, misses: 2, refreshed: 1 });
  });

  test('stale-while-revalidate: a slow refresh serves the old value, and the refresh lands for the next request', async () => {
    const clock = { now: 0 };
    const timers = [];
    const cache = createReadCache({ ttlMs: 1000, staleWaitMs: 2500, now: () => clock.now, setTimer: fn => { timers.push(fn); return timers.length; }, clearTimer: () => undefined });
    await cache.get('a', {}, async () => 'v1');
    clock.now = 5000;
    const gate = deferred();
    const seen = [];
    const answer = cache.get('a', {}, () => gate.promise, s => seen.push(s));
    timers.at(-1)(); // Apps Script slower than staleWaitMs
    assert.equal(await answer, 'v1');
    assert.deepEqual(seen, ['stale']);
    gate.resolve('v2');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(await cache.get('a', {}, async () => 'never'), 'v2', 'the background refresh was stored');
    assert.equal(cache.stats.staleServed, 1);
  });

  test('stale-if-error: a failed refresh serves the old value; nothing cached means the error goes through', async () => {
    const clock = { now: 0 };
    const cache = createReadCache({ ttlMs: 1000, now: () => clock.now });
    await cache.get('a', {}, async () => 'old');
    clock.now = 2000;
    const seen = [];
    assert.equal(await cache.get('a', {}, async () => { throw new Error('down'); }, s => seen.push(s)), 'old');
    assert.deepEqual(seen, ['stale-error']);
    await assert.rejects(cache.get('fresh-key', {}, async () => { throw new Error('down'); }), /down/);
    clock.now = 2000 + 31 * 60_000; // past the stale window: no fallback any more
    await assert.rejects(cache.get('a', {}, async () => { throw new Error('down'); }), /down/);
  });

  test('a stale refresh that never settles does not leak an unhandled rejection', async () => {
    const clock = { now: 0 };
    const cache = createReadCache({ ttlMs: 1, staleWaitMs: 1, now: () => clock.now });
    await cache.get('a', {}, async () => 'old');
    clock.now = 10;
    const gate = deferred();
    assert.equal(await cache.get('a', {}, () => gate.promise), 'old');
    gate.reject(new Error('late failure'));
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(cache.size, 1);
  });

  test('different params are different entries', async () => {
    const cache = createReadCache();
    let loads = 0;
    await cache.get('a', { x: 1 }, async () => ++loads);
    await cache.get('a', { x: 2 }, async () => ++loads);
    assert.equal(loads, 2);
    assert.equal(cache.size, 2);
  });

  test('concurrent misses share one upstream call (coalescing)', async () => {
    const cache = createReadCache();
    const gate = deferred();
    let loads = 0;
    const loader = () => { loads += 1; return gate.promise; };
    const all = Promise.all(Array.from({ length: 50 }, () => cache.get('a', { p: 1 }, loader)));
    await new Promise(resolve => setImmediate(resolve));
    gate.resolve(['row']);
    const results = await all;
    assert.equal(loads, 1);
    assert.ok(results.every(r => r[0] === 'row'));
    assert.equal(cache.stats.coalesced, 49);
  });

  test('errors are never cached and are delivered to every coalesced waiter', async () => {
    const cache = createReadCache();
    const gate = deferred();
    let loads = 0;
    const failing = () => { loads += 1; return gate.promise; };
    const waiters = [cache.get('a', {}, failing), cache.get('a', {}, failing)];
    gate.reject(new Error('upstream down'));
    for (const w of waiters) await assert.rejects(w, /upstream down/);
    assert.equal(loads, 1);
    assert.equal(cache.size, 0);
    assert.equal(await cache.get('a', {}, async () => 'ok'), 'ok', 'next call retries');
  });

  test('synchronous throws in the loader become rejections', async () => {
    const cache = createReadCache();
    await assert.rejects(cache.get('a', {}, () => { throw new Error('sync'); }), /sync/);
    assert.equal(cache.size, 0);
  });

  test('invalidate forces a fresh read (old value only if Apps Script then fails); in-flight results are not stored', async () => {
    const cache = createReadCache();
    await cache.get('a', {}, async () => 'old');
    const gate = deferred();
    const slowOld = cache.get('b', {}, () => gate.promise);
    cache.invalidate();
    assert.equal(await cache.get('a', {}, async () => 'after-write'), 'after-write', 'no stale answer after a write');
    cache.invalidate();
    assert.equal(await cache.get('a', {}, async () => { throw new Error('down'); }), 'after-write', 'falls back only on failure');
    let freshLoads = 0;
    const fresh = cache.get('b', {}, async () => { freshLoads += 1; return 'new'; });
    gate.resolve('stale');
    assert.equal(await slowOld, 'stale', 'the request that started before the write still gets its answer');
    assert.equal(await fresh, 'new', 'a request after the write does not join the old load');
    assert.equal(freshLoads, 1);
    assert.equal(await cache.get('b', {}, async () => 'never'), 'new', 'only the post-write value is cached');
  });

  test('stale in-flight load finishing after invalidate does not evict the new in-flight load', async () => {
    const cache = createReadCache();
    const oldGate = deferred();
    const newGate = deferred();
    const old = cache.get('k', {}, () => oldGate.promise);
    cache.invalidate();
    let loads = 0;
    const current = cache.get('k', {}, () => { loads += 1; return newGate.promise; });
    oldGate.resolve('old');
    await old;
    const joined = cache.get('k', {}, () => { loads += 1; return 'extra'; });
    newGate.resolve('new');
    assert.equal(await current, 'new');
    assert.equal(await joined, 'new');
    assert.equal(loads, 1);
  });

  test('bounded: oldest entries are evicted beyond maxEntries', async () => {
    const cache = createReadCache({ maxEntries: 3 });
    for (let i = 0; i < 10; i += 1) await cache.get('a', { i }, async () => i);
    assert.equal(cache.size, 3);
    let reloaded = false;
    await cache.get('a', { i: 0 }, async () => { reloaded = true; return 0; });
    assert.equal(reloaded, true);
  });

  test('ttlMs 0 disables caching entirely', async () => {
    const cache = createReadCache({ ttlMs: 0 });
    let loads = 0;
    await cache.get('a', {}, async () => ++loads);
    await cache.get('a', {}, async () => ++loads);
    assert.equal(loads, 2);
    assert.equal(cache.size, 0);
  });

  test('undefined / null values are cached like any value', async () => {
    const cache = createReadCache();
    let loads = 0;
    await cache.get('a', {}, async () => { loads += 1; return undefined; });
    assert.equal(await cache.get('a', {}, async () => { loads += 1; return 'x'; }), undefined);
    assert.equal(loads, 1);
  });
});
