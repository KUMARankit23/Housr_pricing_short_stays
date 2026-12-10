/**
 * Chaos tests: the data source misbehaves in every way we can think of.
 * The app must answer with a clean JSON error, never crash, never leak.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'net';
import { startApp, jsonResponse, delayed, assertJsonError, captureConsole, defaultUpstream } from './helpers.mjs';

const DATA_ROUTES = ['/api/properties', '/api/pricing', '/api/trends?property=x&site=housr', '/api/reviews', '/api/reviews/log', '/api/ratings/history'];

const unhandled = [];
const onUnhandled = (reason) => unhandled.push(reason);
before(() => process.on('unhandledRejection', onUnhandled));
after(() => {
  process.off('unhandledRejection', onUnhandled);
  assert.deepEqual(unhandled, [], 'no unhandled promise rejections');
});

async function closedPort() {
  return new Promise(resolve => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function withApp(options, fn) {
  let local;
  await captureConsole(async () => {
    local = await startApp({ cacheTtlMs: 0, ...options });
    try {
      await fn(local, await local.signIn());
    } finally {
      await local.close();
    }
  });
}

async function hitAll(local, cookie) {
  const out = [];
  for (const path of DATA_ROUTES) out.push(await local.request(path, { cookie }));
  out.push(await local.request('/api/properties', { method: 'POST', cookie, body: { property_name: 'a', city: 'b' } }));
  out.push(await local.request('/api/properties/p', { method: 'PUT', cookie, body: { notes: 'x' } }));
  out.push(await local.request('/api/properties/p', { method: 'DELETE', cookie }));
  return out;
}

describe('Apps Script unavailable', () => {
  test('connection refused (real socket) → 502 on every data route; health and auth unaffected', async () => {
    const port = await closedPort();
    const refused = (url, init) => {
      const target = new URL(url);
      return fetch(`http://127.0.0.1:${port}${target.pathname}${target.search}`, init);
    };
    await withApp({ upstream: refused }, async (local, cookie) => {
      for (const response of await hitAll(local, cookie)) {
        const body = await assertJsonError(response, 502);
        assert.equal(body.error, 'Could not reach the pricing data source.');
      }
      assert.equal((await local.request('/api/health')).status, 200);
      assert.equal((await local.request('/api/auth/me', { cookie })).status, 200);
    });
  });

  test('DNS failure / reset / sync throw → 502', async () => {
    const errors = [
      () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })),
      () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })),
      () => { throw new Error('sync explode'); }
    ];
    for (const upstream of errors) {
      await withApp({ upstream }, async (local, cookie) => {
        for (const response of await hitAll(local, cookie)) await assertJsonError(response, 502);
      });
    }
  });

  test('slow beyond the timeout → 504 for reads and writes, answered near the timeout', async () => {
    await withApp({ upstream: delayed(3_000), appsScriptTimeoutMs: 100 }, async (local, cookie) => {
      const started = Date.now();
      const responses = await hitAll(local, cookie);
      for (const response of responses) {
        const body = await assertJsonError(response, 504);
        assert.equal(body.error, 'The pricing data source took too long to respond.');
      }
      assert.ok(Date.now() - started < 9 * 1_000, 'each request gave up at ~100 ms');
    });
  });

  test('slow but within the timeout → 200', async () => {
    await withApp({ upstream: delayed(50), appsScriptTimeoutMs: 1_000 }, async (local, cookie) => {
      assert.equal((await local.request('/api/properties', { cookie })).status, 200);
    });
  });
});

describe('Apps Script returns garbage', () => {
  const replies = {
    'HTML login page': () => new Response('<!DOCTYPE html><html><body>Sign in - Google Accounts</body></html>', { headers: { 'content-type': 'text/html' } }),
    'empty body': () => new Response(''),
    'truncated JSON': () => new Response('{"ok":true,"data":[{"a":'),
    'binary': () => new Response(new Uint8Array([0, 159, 146, 150, 255])),
    'ok:false': () => jsonResponse({ ok: false, error: 'Sheet not found' }),
    'HTTP 503': () => new Response('Service Unavailable', { status: 503 }),
    'HTTP 302 to login': () => new Response('', { status: 302, headers: { location: 'https://accounts.google.com' } })
  };
  for (const [name, upstream] of Object.entries(replies)) {
    test(`${name} → 4xx/502 JSON on every data route, never 500`, async () => {
      await withApp({ upstream }, async (local, cookie) => {
        for (const response of await hitAll(local, cookie)) {
          assert.ok([400, 502].includes(response.status), `${name}: ${response.status}`);
          await assertJsonError(response, response.status);
        }
      });
    });
  }

  test('write ok:false with a user-facing reason → 400 with that reason', async () => {
    await withApp({ upstream: () => jsonResponse({ ok: false, error: 'Sheet not found' }) }, async (local, cookie) => {
      const response = await local.request('/api/properties/p', { method: 'DELETE', cookie });
      assert.equal((await assertJsonError(response, 400)).error, 'Sheet not found');
    });
  });

  test('fetch resolving to a non-Response value → generic 500, nothing leaked', async () => {
    let lines;
    let body;
    lines = await captureConsole(async () => {
      const local = await startApp({ upstream: () => undefined, cacheTtlMs: 0 });
      try {
        const response = await local.request('/api/properties', { cookie: await local.signIn() });
        body = await assertJsonError(response, 500);
        assert.equal(body.error, 'Internal server error');
      } finally {
        await local.close();
      }
    });
    assert.ok(lines.some(l => l.startsWith('[server] unhandled error:')));
  });

  test('wrong data shapes are normalised (reviews string → [], history object → [])', async () => {
    await withApp({ upstream: () => jsonResponse({ ok: true, data: 'not-an-array' }) }, async (local, cookie) => {
      assert.deepEqual(await (await local.request('/api/reviews', { cookie })).json(), []);
      assert.deepEqual(await (await local.request('/api/reviews/log', { cookie })).json(), []);
      assert.deepEqual(await (await local.request('/api/ratings/history', { cookie })).json(), []);
    });
  });

  test('large upstream payload (≈5 MB) is passed through', async () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ property: `P${i}`, notes: 'x'.repeat(200) }));
    await withApp({ upstream: () => jsonResponse({ ok: true, data: rows }) }, async (local, cookie) => {
      const response = await local.request('/api/properties', { cookie });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).length, 20_000);
    });
  });
});

describe('intermittent failures and concurrency', () => {
  test('every other call fails: the read retry absorbs it, every request is 200, server stays healthy', async () => {
    let n = 0;
    const flaky = (url, init) => (n++ % 2 ? new Response('boom', { status: 500 }) : defaultUpstream(url, init));
    await withApp({ upstream: flaky, cacheTtlMs: 0 }, async (local, cookie) => {
      const statuses = [];
      for (let i = 0; i < 20; i += 1) statuses.push((await local.request('/api/properties', { cookie })).status);
      assert.deepEqual([...new Set(statuses)], [200]);
      assert.equal((await local.request('/api/health')).status, 200);
    });
  });

  test('150 concurrent mixed requests (Windows loopback accept-backlog caps a burst of new sockets at ~200) while the source flaps between ok / slow / down / garbage', async () => {
    let n = 0;
    const modes = [
      defaultUpstream,
      delayed(400),
      () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })),
      () => new Response('<html>'),
      delayed(5, defaultUpstream)
    ];
    const chaotic = (url, init) => modes[n++ % modes.length](url, init);
    await withApp({ upstream: chaotic, appsScriptTimeoutMs: 150 }, async (local, cookie) => {
      const rssBefore = process.memoryUsage().rss;
      const jobs = Array.from({ length: 150 }, (_, i) => {
        const path = DATA_ROUTES[i % DATA_ROUTES.length];
        if (i % 10 === 0) return local.request('/api/properties/p', { method: 'DELETE', cookie });
        if (i % 15 === 0) return local.request('/api/health');
        return local.request(path, { cookie });
      });
      const responses = await Promise.all(jobs);
      const statuses = responses.map(r => r.status);
      for (const r of responses) {
        assert.ok([200, 502, 504].includes(r.status), String(r.status));
        assert.equal(typeof (await r.json()), 'object');
      }
      assert.ok(statuses.includes(200) && statuses.includes(502) && statuses.includes(504), `saw ${[...new Set(statuses)]}`);
      assert.equal((await local.request('/api/health')).status, 200);
      assert.ok(process.memoryUsage().rss - rssBefore < 200 * 1024 * 1024, 'no runaway memory');
    });
  });

  test('clients disconnecting while the upstream is slow do not crash the server', async () => {
    await withApp({ upstream: delayed(300), appsScriptTimeoutMs: 1_000 }, async (local, cookie) => {
      const aborts = Array.from({ length: 30 }, () => {
        const controller = new AbortController();
        const p = fetch(`${local.url}/api/properties`, { headers: { Cookie: cookie }, signal: controller.signal }).catch(e => e.name);
        setTimeout(() => controller.abort(), 20);
        return p;
      });
      const results = await Promise.all(aborts);
      assert.ok(results.every(r => r === 'AbortError'));
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.equal((await local.request('/api/health')).status, 200);
      assert.equal((await local.request('/api/properties', { cookie })).status, 200);
    });
  });
});

describe('misconfiguration', () => {
  for (const missing of ['APPS_SCRIPT_URL', 'APPS_SCRIPT_TOKEN', 'AUTH_USER_ID', 'AUTH_PASSWORD_HASH', 'AUTH_SESSION_SECRET']) {
    test(`missing ${missing} → health 503 ok:false, every other route 503`, async () => {
      const { makeEnv } = await import('./helpers.mjs');
      const env = await makeEnv();
      delete env[missing];
      const local = await startApp({ env });
      try {
        const health = await local.request('/api/health');
        assert.equal(health.status, 503);
        assert.equal((await health.json()).ok, false);
        for (const [method, path] of [['GET', '/api/properties'], ['POST', '/api/auth/login'], ['POST', '/api/properties'], ['GET', '/api/nope']]) {
          const response = await local.request(path, { method, body: method === 'POST' ? {} : undefined });
          assert.equal((await assertJsonError(response, 503)).error, 'Service is not configured yet.');
        }
        assert.equal(local.calls.length, 0);
      } finally {
        await local.close();
      }
    });
  }
});
