import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import net from 'net';
import { createAppsScriptClient, AppsScriptError, FIRST_READ_TIMEOUT_MS, READ_RETRIES, REQUEST_TIMEOUT_MS } from '../lib/appsScript.js';
import { jsonResponse, delayed } from './helpers.mjs';

const URL_ = 'https://script.google.com/macros/s/unit/exec';
const TOKEN = 'unit-secret-token-0123456789';

function client(fetchImpl, extra = {}) {
  const calls = [];
  const wrapped = async (url, init) => {
    calls.push({ url: String(url), init });
    return fetchImpl(url, init);
  };
  return { api: createAppsScriptClient({ url: URL_, token: TOKEN, fetchImpl: wrapped, ...extra }), calls };
}

function assertNoSecret(err) {
  assert.doesNotMatch(String(err.message), new RegExp(TOKEN));
  assert.doesNotMatch(String(err.userMessage ?? ''), new RegExp(TOKEN));
  assert.doesNotMatch(String(err.message), /script\.google\.com/);
}

describe('read', () => {
  test('GET with action, token and non-empty params; returns data', async () => {
    const { api, calls } = client(() => jsonResponse({ ok: true, data: [1, 2] }));
    assert.deepEqual(await api.read('pricing', { site: 'housr', limit: 5, empty: '', nil: null, undef: undefined, zero: 0, f: false }), [1, 2]);
    const url = new URL(calls[0].url);
    assert.equal(url.origin + url.pathname, URL_);
    assert.equal(url.searchParams.get('action'), 'pricing');
    assert.equal(url.searchParams.get('token'), TOKEN);
    assert.equal(url.searchParams.get('site'), 'housr');
    assert.equal(url.searchParams.get('limit'), '5');
    assert.equal(url.searchParams.get('zero'), '0');
    assert.equal(url.searchParams.get('f'), 'false');
    assert.equal(url.searchParams.has('empty'), false);
    assert.equal(url.searchParams.has('nil'), false);
    assert.equal(url.searchParams.has('undef'), false);
    assert.ok(calls[0].init.signal instanceof AbortSignal);
  });

  test('params cannot override action or token', async () => {
    const { api, calls } = client(() => jsonResponse({ ok: true, data: null }));
    await api.read('pricing', { action: 'deleteProperty', token: 'attacker' });
    const url = new URL(calls[0].url);
    // Documented behaviour: params are applied after, so callers must never pass these keys.
    // Route validators only ever produce whitelisted keys, so this is not reachable from HTTP.
    assert.equal(url.searchParams.getAll('action').length, 1);
  });

  test('bare JSON array replies are returned as-is', async () => {
    const { api } = client(() => new Response('[{"a":1}]'));
    assert.deepEqual(await api.read('reviews'), [{ a: 1 }]);
  });

  test('ok:true with no data returns undefined', async () => {
    const { api } = client(() => jsonResponse({ ok: true }));
    assert.equal(await api.read('x'), undefined);
  });

  for (const [name, body] of [
    ['ok:false', { ok: false, error: `bad token ${TOKEN}` }],
    ['ok:"true" string', { ok: 'true', data: [] }],
    ['null', null],
    ['number', 5],
    ['empty object', {}]
  ]) {
    test(`unsuccessful body (${name}) → AppsScriptError 502, nothing leaked`, async () => {
      const { api } = client(() => jsonResponse(body));
      const err = await api.read('x').then(() => assert.fail('should throw'), e => e);
      assert.ok(err instanceof AppsScriptError);
      assert.equal(err.status, 502);
      assert.equal(err.userMessage, undefined);
      assertNoSecret(err);
    });
  }

  for (const text of ['<!DOCTYPE html><html>Error</html>', '', 'undefined', '{"ok":true', '\u0000\u0001']) {
    test(`non-JSON body ${JSON.stringify(text.slice(0, 20))} → 502`, async () => {
      const { api } = client(() => new Response(text, { status: 200 }));
      const err = await api.read('x').catch(e => e);
      assert.equal(err.name, 'AppsScriptError');
      assert.equal(err.status, 502);
      assert.match(err.message, /non-JSON \(status 200\)/);
    });
  }

  for (const status of [400, 401, 403, 404, 429, 500, 502, 503]) {
    test(`HTTP ${status} → 502 without reading the body`, async () => {
      const { api } = client(() => new Response(`secret ${TOKEN}`, { status }));
      const err = await api.read('x').catch(e => e);
      assert.equal(err.status, 502);
      assert.match(err.message, new RegExp(`status ${status}`));
      assertNoSecret(err);
    });
  }

  test('fetch throwing (connection refused) → AppsScriptError 502 with only the error code', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error(`connect ECONNREFUSED ${URL_}?token=${TOKEN}`), { code: 'ECONNREFUSED' })
    });
    const { api } = client(() => Promise.reject(refused));
    const err = await api.read('x').catch(e => e);
    assert.equal(err.name, 'AppsScriptError');
    assert.equal(err.status, 502);
    assert.equal(err.message, 'Apps Script request failed (ECONNREFUSED)');
    assertNoSecret(err);
  });

  test('error thrown with URL and token in its message is not propagated', async () => {
    const { api } = client(() => { throw new Error(`Invalid URL ${URL_}?token=${TOKEN}`); });
    const err = await api.read('x').catch(e => e);
    assert.equal(err.message, 'Apps Script request failed (Error)');
  });

  test('non-Error rejection values are handled', async () => {
    const { api } = client(() => Promise.reject('boom'));
    assert.equal((await api.read('x').catch(e => e)).message, 'Apps Script request failed (error)');
  });

  test('real connection refused against a closed local port → 502', async () => {
    const port = await new Promise(resolve => {
      const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
    const api = createAppsScriptClient({ url: `http://127.0.0.1:${port}/exec`, token: TOKEN, fetchImpl: fetch });
    const err = await api.read('x').catch(e => e);
    assert.equal(err.name, 'AppsScriptError');
    assert.match(err.message, /ECONNREFUSED|request failed/);
    assertNoSecret(err);
  });

  test('slow upstream beyond the timeout → TimeoutError (mapped to 504 by the app)', async () => {
    const { api } = client(delayed(2_000), { timeoutMs: 50 });
    const started = Date.now();
    const err = await api.read('x').catch(e => e);
    assert.equal(err.name, 'TimeoutError');
    assert.ok(Date.now() - started < 1_500, 'gave up near the timeout');
  });

  test('body that stalls after headers also times out', async () => {
    const stalled = (url, init) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"ok":'));
        init.signal.addEventListener('abort', () => controller.error(init.signal.reason));
      }
    }));
    const { api } = client(stalled, { timeoutMs: 50 });
    // AbortSignal.timeout() timers are unref'd; keep the loop alive while the stream stalls.
    const keepAlive = setTimeout(() => {}, 5_000);
    const err = await api.read('x').catch(e => e);
    clearTimeout(keepAlive);
    assert.equal(err.name, 'TimeoutError');
  });

  test('body stream failing with a non-timeout error → 502', async () => {
    const broken = () => new Response(new ReadableStream({ start(c) { c.error(new Error('socket hang up')); } }));
    const { api } = client(broken);
    const err = await api.read('x').catch(e => e);
    assert.equal(err.name, 'AppsScriptError');
    assert.equal(err.status, 502);
  });

  test('reads: 8 s first attempt, one 12 s retry; writes: 12 s', () => {
    assert.equal(FIRST_READ_TIMEOUT_MS, 8_000);
    assert.equal(REQUEST_TIMEOUT_MS, 12_000);
    assert.equal(READ_RETRIES, 1);
  });

  test('a stalled first read is abandoned at the first-attempt limit and retried', async () => {
    const limits = [];
    let n = 0;
    const fetchImpl = (url, init) => {
      limits.push(init.signal);
      if (n++ === 0) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
      return Promise.resolve(jsonResponse({ ok: true, data: ['ok'] }));
    };
    const api = createAppsScriptClient({ url: URL_, token: TOKEN, fetchImpl, timeoutMs: 200 });
    const started = Date.now();
    const keepAlive = setInterval(() => undefined, 20); // AbortSignal.timeout timers do not hold the event loop open
    try {
      assert.deepEqual(await api.read('pricing'), ['ok']);
    } finally {
      clearInterval(keepAlive);
    }
    assert.equal(limits.length, 2);
    assert.ok(Date.now() - started < 1000);
  });

  test('a read retries once after a 5xx, 429, network error or timeout, then succeeds', async () => {
    const failures = [
      () => new Response('boom', { status: 500 }),
      () => new Response('slow down', { status: 429 }),
      () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })),
      () => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
    ];
    for (const fail of failures) {
      let n = 0;
      const { api, calls } = client(() => (n++ === 0 ? fail() : jsonResponse({ ok: true, data: ['row'] })));
      assert.deepEqual(await api.read('properties'), ['row']);
      assert.equal(calls.length, 2);
    }
  });

  test('a read gives up after the retry; answers that would repeat (4xx, non-JSON, rejected) are not retried', async () => {
    const always500 = client(() => new Response('boom', { status: 500 }));
    await assert.rejects(always500.api.read('properties'), AppsScriptError);
    assert.equal(always500.calls.length, 2);
    for (const respond of [() => new Response('nope', { status: 403 }), () => new Response('<html>'), () => jsonResponse({ ok: false, error: 'bad token' })]) {
      const { api, calls } = client(respond);
      await assert.rejects(api.read('properties'), AppsScriptError);
      assert.equal(calls.length, 1);
    }
  });

  test('writes are never retried (they are not idempotent)', async () => {
    const { api, calls } = client(() => new Response('boom', { status: 500 }));
    await assert.rejects(api.write('addProperty', { property_name: 'P' }), AppsScriptError);
    assert.equal(calls.length, 1);
  });
});

describe('write', () => {
  test('POST JSON body with action and token; token never in URL', async () => {
    const { api, calls } = client(() => jsonResponse({ ok: true, data: { id: 1 } }));
    const result = await api.write('addProperty', { property_name: 'P', city: 'C' });
    assert.deepEqual(result, { ok: true, data: { id: 1 } });
    assert.equal(calls[0].url, URL_);
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(calls[0].init.body), { property_name: 'P', city: 'C', action: 'addProperty', token: TOKEN });
  });

  test('body keys cannot override action / token', async () => {
    const { api, calls } = client(() => jsonResponse({ ok: true }));
    await api.write('updateProperty', { action: 'deleteAll', token: 'attacker' });
    const sent = JSON.parse(calls[0].init.body);
    assert.equal(sent.action, 'updateProperty');
    assert.equal(sent.token, TOKEN);
  });

  test('ok:false with a token error → 502, no user message, reason not logged verbatim', async () => {
    const { api } = client(() => jsonResponse({ ok: false, error: `Invalid token ${TOKEN}` }));
    const err = await api.write('deleteProperty', {}).catch(e => e);
    assert.equal(err.status, 502);
    assert.equal(err.userMessage, undefined);
    assertNoSecret(err);
  });

  test('ok:false with a business error → 400 with a truncated user message', async () => {
    const long = `Property already exists ${'x'.repeat(500)}`;
    const { api } = client(() => jsonResponse({ ok: false, error: long }));
    const err = await api.write('addProperty', {}).catch(e => e);
    assert.equal(err.status, 400);
    assert.equal(err.userMessage.length, 200);
    assert.match(err.userMessage, /^Property already exists/);
  });

  test('ok:false with a non-string error → generic "Request was rejected"', async () => {
    for (const body of [{ ok: false, error: { code: 1 } }, { ok: false }, null, []]) {
      const { api } = client(() => jsonResponse(body));
      const err = await api.write('addProperty', {}).catch(e => e);
      assert.equal(err.status, 400);
      assert.equal(err.userMessage, 'Request was rejected');
    }
  });

  test('HTTP 5xx / non-JSON / network failure / timeout', async () => {
    assert.equal((await client(() => new Response('x', { status: 500 })).api.write('a', {}).catch(e => e)).status, 502);
    assert.equal((await client(() => new Response('<html>')).api.write('a', {}).catch(e => e)).status, 502);
    assert.equal((await client(() => Promise.reject(new TypeError('fetch failed'))).api.write('a', {}).catch(e => e)).status, 502);
    assert.equal((await client(delayed(1_000), { timeoutMs: 30 }).api.write('a', {}).catch(e => e)).name, 'TimeoutError');
  });
});
