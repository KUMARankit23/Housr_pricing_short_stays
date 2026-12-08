/**
 * Read cache wired into the app: 60 s TTL, keyed by action + params, coalescing,
 * errors never cached, writes invalidate.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, delayed, defaultUpstream } from './helpers.mjs';

async function withApp(options, fn) {
  const local = await startApp(options);
  try {
    await fn(local, await local.signIn());
  } finally {
    await local.close();
  }
}

const reads = (local) => local.calls.filter(c => c.init.method !== 'POST').length;

describe('read cache', () => {
  test('identical reads within 60 s hit the cache; after 60 s they go upstream again', async () => {
    await withApp({}, async (local, cookie) => {
      for (let i = 0; i < 5; i += 1) assert.equal((await local.request('/api/pricing?site=housr', { cookie })).status, 200);
      assert.equal(reads(local), 1);
      local.clock.now += 59_000;
      await local.request('/api/pricing?site=housr', { cookie });
      assert.equal(reads(local), 1);
      local.clock.now += 1_000;
      await local.request('/api/pricing?site=housr', { cookie });
      assert.equal(reads(local), 2);
    });
  });

  test('different actions / params are cached separately; equivalent params share an entry', async () => {
    await withApp({}, async (local, cookie) => {
      await local.request('/api/pricing?site=housr&city=Pune', { cookie });
      await local.request('/api/pricing?city=Pune&site=housr', { cookie });
      await local.request('/api/pricing?city=Pune&site=housr&unknown=1', { cookie });
      assert.equal(reads(local), 1);
      await local.request('/api/pricing?site=goibibo', { cookie });
      await local.request('/api/properties', { cookie });
      await local.request('/api/reviews', { cookie });
      assert.equal(reads(local), 4);
    });
  });

  test('history filters are applied after the cache (one upstream read serves all filters)', async () => {
    await withApp({}, async (local, cookie) => {
      await local.request('/api/reviews/log', { cookie });
      await local.request('/api/reviews/log?site=goibibo', { cookie });
      await local.request('/api/reviews/log?from=2026-01-01', { cookie });
      assert.equal(reads(local), 1);
    });
  });

  test('concurrent identical misses share one upstream call', async () => {
    await withApp({ upstream: delayed(150) }, async (local, cookie) => {
      const responses = await Promise.all(Array.from({ length: 50 }, () => local.request('/api/properties', { cookie })));
      assert.ok(responses.every(r => r.status === 200));
      const bodies = await Promise.all(responses.map(r => r.json()));
      assert.ok(bodies.every(b => b[0].action === 'properties'));
      assert.equal(reads(local), 1);
    });
  });

  test('errors are never cached', async () => {
    let fail = true;
    const upstream = (url, init) => (fail ? new Response('down', { status: 500 }) : defaultUpstream(url, init));
    await withApp({ upstream }, async (local, cookie) => {
      assert.equal((await local.request('/api/properties', { cookie })).status, 502);
      assert.equal((await local.request('/api/properties', { cookie })).status, 502);
      fail = false;
      assert.equal((await local.request('/api/properties', { cookie })).status, 200);
      assert.equal((await local.request('/api/properties', { cookie })).status, 200);
      assert.equal(reads(local), 3);
    });
  });

  test('concurrent waiters all get the error when the shared call fails', async () => {
    await withApp({ upstream: delayed(100, () => new Response('<html>')) }, async (local, cookie) => {
      const responses = await Promise.all(Array.from({ length: 10 }, () => local.request('/api/properties', { cookie })));
      assert.ok(responses.every(r => r.status === 502));
      assert.equal(reads(local), 1);
    });
  });

  test('timeouts are not cached', async () => {
    let slow = true;
    const upstream = (url, init) => (slow ? delayed(500)(url, init) : defaultUpstream(url, init));
    await withApp({ upstream, appsScriptTimeoutMs: 50 }, async (local, cookie) => {
      assert.equal((await local.request('/api/properties', { cookie })).status, 504);
      slow = false;
      assert.equal((await local.request('/api/properties', { cookie })).status, 200);
    });
  });

  for (const [method, path, body] of [
    ['POST', '/api/properties', { property_name: 'a', city: 'b' }],
    ['PUT', '/api/properties/p', { notes: 'x' }],
    ['DELETE', '/api/properties/p']
  ]) {
    test(`${method} invalidates the cache (also when the write fails)`, async () => {
      let failWrites = false;
      const upstream = (url, init) => (init.method === 'POST' && failWrites ? new Response('x', { status: 500 }) : defaultUpstream(url, init));
      await withApp({ upstream }, async (local, cookie) => {
        await local.request('/api/properties', { cookie });
        await local.request('/api/properties', { cookie });
        assert.equal(reads(local), 1);
        assert.ok([200, 201].includes((await local.request(path, { method, cookie, body })).status));
        await local.request('/api/properties', { cookie });
        assert.equal(reads(local), 2);
        failWrites = true;
        assert.equal((await local.request(path, { method, cookie, body })).status, 502);
        await local.request('/api/properties', { cookie });
        assert.equal(reads(local), 3);
      });
    });
  }

  test('rejected (400) writes never reach upstream and do not invalidate', async () => {
    await withApp({}, async (local, cookie) => {
      await local.request('/api/properties', { cookie });
      assert.equal((await local.request('/api/properties', { method: 'POST', cookie, body: {} })).status, 400);
      await local.request('/api/properties', { cookie });
      assert.equal(reads(local), 1);
    });
  });

  test('a read in flight during a write is not cached afterwards', async () => {
    let version = 1;
    const upstream = (url, init) => {
      if (init.method === 'POST') {
        version += 1;
        return defaultUpstream(url, init);
      }
      const seen = version;
      return delayed(150, () => new Response(JSON.stringify({ ok: true, data: [{ version: seen }] })))(url, init);
    };
    await withApp({ upstream }, async (local, cookie) => {
      const inflight = local.request('/api/properties', { cookie });
      await new Promise(resolve => setTimeout(resolve, 30));
      assert.equal((await local.request('/api/properties/p', { method: 'DELETE', cookie })).status, 200);
      assert.equal((await (await inflight).json())[0].version, 1);
      assert.equal((await (await local.request('/api/properties', { cookie })).json())[0].version, 2, 'fresh data after the write');
    });
  });

  test('unauthenticated requests never reach the cache or upstream', async () => {
    await withApp({}, async (local, cookie) => {
      await local.request('/api/properties', { cookie });
      assert.equal((await local.request('/api/properties')).status, 401);
      assert.equal(reads(local), 1);
    });
  });

  test('cacheTtlMs: 0 disables caching', async () => {
    await withApp({ cacheTtlMs: 0 }, async (local, cookie) => {
      await local.request('/api/properties', { cookie });
      await local.request('/api/properties', { cookie });
      assert.equal(reads(local), 2);
    });
  });
});
