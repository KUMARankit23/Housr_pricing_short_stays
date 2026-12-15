/**
 * Integration tests: every endpoint × valid / invalid input, status codes, error
 * body shape, CORS, rate-limit headers, sessions and the full sign-in journey.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  startApp, sessionCookieFrom, assertJsonError, jsonResponse, delayed,
  USER_ID, PHONE, PASSWORD, ORIGIN, EVIL_ORIGIN, SESSION_COOKIE, CSRF_HEADER
} from './helpers.mjs';

const ROUTES = [
  ['GET', '/api/health'],
  ['POST', '/api/auth/login'],
  ['POST', '/api/auth/logout'],
  ['GET', '/api/auth/me'],
  ['GET', '/api/properties'],
  ['GET', '/api/pricing'],
  ['GET', '/api/trends?property=x&site=housr'],
  ['GET', '/api/reviews'],
  ['GET', '/api/reviews/log'],
  ['GET', '/api/ratings/history'],
  ['POST', '/api/properties'],
  ['PUT', '/api/properties/abc'],
  ['DELETE', '/api/properties/abc']
];

let ctx;
let cookie;

before(async () => {
  ctx = await startApp({ cacheTtlMs: 0 });
  cookie = await ctx.signIn();
});
after(() => ctx.close());
beforeEach(() => { ctx.calls.length = 0; });

describe('health', () => {
  test('GET → 200 {ok, service, timestamp} using the injected clock', async () => {
    const response = await ctx.request('/api/health');
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['ok', 'service', 'timestamp']);
    assert.equal(body.ok, true);
    assert.equal(body.timestamp, new Date(ctx.clock.now).toISOString());
  });

  test('HEAD → 200 with no body', async () => {
    const response = await ctx.request('/api/health', { method: 'HEAD' });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '');
  });

  test('POST /api/health → 404 for a signed-in user (method not routed)', async () => {
    await assertJsonError(await ctx.request('/api/health', { method: 'POST', cookie, body: {} }), 404);
  });
});

describe('data routes: happy paths', () => {
  test('GET /api/properties → upstream data', async () => {
    const response = await ctx.request('/api/properties', { cookie });
    assert.equal(response.status, 200);
    assert.equal((await response.json())[0].action, 'properties');
    assert.equal(ctx.calls.length, 1);
  });

  test('GET /api/pricing maps validated query params to upstream names', async () => {
    const response = await ctx.request('/api/pricing?property=Housr%20Wakad&city=Pune&site=goibibo&fromDate=2026-01-01&toDate=2026-01-31&limit=20&ignored=1', { cookie });
    assert.equal(response.status, 200);
    const sent = new URL(ctx.calls[0].url).searchParams;
    assert.equal(sent.get('action'), 'pricing');
    assert.equal(sent.get('property'), 'Housr Wakad');
    assert.equal(sent.get('from_date'), '2026-01-01');
    assert.equal(sent.get('to_date'), '2026-01-31');
    assert.equal(sent.get('limit'), '20');
    assert.equal(sent.has('ignored'), false, 'unknown params are not forwarded');
    assert.equal(sent.has('fromDate'), false);
  });

  test('GET /api/trends → object', async () => {
    const response = await ctx.request('/api/trends?property=X&site=housr&days=7', { cookie });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { points: [1, 2, 3] });
    assert.equal(new URL(ctx.calls[0].url).searchParams.get('days'), '7');
  });

  test('GET /api/reviews, /api/reviews/log, /api/ratings/history → arrays', async () => {
    for (const path of ['/api/reviews', '/api/reviews/log', '/api/ratings/history']) {
      const response = await ctx.request(path, { cookie });
      assert.equal(response.status, 200, path);
      assert.ok(Array.isArray(await response.json()), path);
    }
    assert.deepEqual(ctx.calls.map(c => new URL(c.url).searchParams.get('action')), ['reviews', 'reviewLog', 'ratingHistory']);
  });

  test('POST /api/properties → 201 {ok, data}', async () => {
    const response = await ctx.request('/api/properties', { method: 'POST', cookie, body: { property_name: 'New', city: 'Pune', extra: 'dropped' } });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true, data: { echoed: 'addProperty' } });
    const sent = JSON.parse(ctx.calls[0].init.body);
    assert.deepEqual(Object.keys(sent).sort(), ['action', 'city', 'property_name', 'token']);
  });

  test('PUT /api/properties/:id → 200 {ok, data}', async () => {
    const response = await ctx.request('/api/properties/prop-1', { method: 'PUT', cookie, body: { notes: 'hi', is_active: true } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, data: { echoed: 'updateProperty' } });
    assert.deepEqual(JSON.parse(ctx.calls[0].init.body).updates, { notes: 'hi', is_active: true });
  });

  test('DELETE /api/properties/:id → 200 {ok, message, property_id}', async () => {
    const response = await ctx.request('/api/properties/prop-1', { method: 'DELETE', cookie });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, message: 'deleteProperty done', property_id: 'prop-1' });
  });
});

describe('data routes: invalid input → 400 {error}, upstream never called', () => {
  const cases = [
    ['GET', '/api/pricing?site=amazon'],
    ['GET', '/api/pricing?site=housr&site=goibibo'],
    ['GET', '/api/pricing?fromDate=2026-02-30'],
    ['GET', '/api/pricing?toDate=x'],
    ['GET', '/api/pricing?limit=0'],
    ['GET', '/api/pricing?limit=10001'],
    ['GET', `/api/pricing?property=${'p'.repeat(201)}`],
    ['GET', '/api/pricing?property[$gt]='],
    ['GET', '/api/trends'],
    ['GET', '/api/trends?site=housr'],
    ['GET', '/api/trends?property=x&site=housr&days=366'],
    ['GET', '/api/reviews/log?site=housr'],
    ['GET', '/api/reviews/log?from=bad'],
    ['GET', '/api/ratings/history?to=2026-13-01'],
    ['GET', '/api/ratings/history?city[a]=b'],
    ['POST', '/api/properties', {}],
    ['POST', '/api/properties', { property_name: 'x' }],
    ['POST', '/api/properties', { property_name: 'x'.repeat(151), city: 'y' }],
    ['POST', '/api/properties', []],
    ['PUT', '/api/properties/abc', {}],
    ['PUT', '/api/properties/abc', { role: 'admin' }],
    ['PUT', '/api/properties/abc', { is_active: 'yes' }],
    ['PUT', '/api/properties/abc', { housr_url: 'javascript:alert(1)' }],
    ['PUT', '/api/properties/a%20b', { notes: 'x' }],
    ['PUT', `/api/properties/${'x'.repeat(101)}`, { notes: 'x' }],
    ['DELETE', '/api/properties/a%27b'],
    ['DELETE', `/api/properties/${'x'.repeat(101)}`]
  ];
  for (const [method, path, body] of cases) {
    test(`${method} ${path.slice(0, 60)}${body ? ` ${JSON.stringify(body).slice(0, 40)}` : ''}`, async () => {
      await assertJsonError(await ctx.request(path, { method, cookie, body }), 400);
      assert.equal(ctx.calls.length, 0);
    });
  }

  test('invalid JSON → 400 {error}', async () => {
    const body = await assertJsonError(await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: '{"property_name":' }), 400);
    assert.equal(body.error, 'Request body is not valid JSON.');
  });

  test('JSON primitives at top level (strict mode) → 400', async () => {
    for (const raw of ['"x"', '5', 'null', 'true']) {
      await assertJsonError(await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: raw }), 400);
    }
  });

  test('wrong content type: body is ignored → 400 validation error (never parsed as JSON)', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'application/xml']) {
      const response = await ctx.request('/api/properties', {
        method: 'POST', cookie, rawBody: 'property_name=x&city=y', headers: { 'Content-Type': type }
      });
      await assertJsonError(response, 400);
    }
    assert.equal(ctx.calls.length, 0);
  });

  test('unsupported charset → 415 {error} (was 500 before the fix)', async () => {
    const response = await ctx.request('/api/properties', {
      method: 'POST', cookie, rawBody: '{}', headers: { 'Content-Type': 'application/json; charset=latin1' }
    });
    await assertJsonError(response, 415);
  });

  test('unsupported Content-Encoding → 415 {error}', async () => {
    const response = await ctx.raw({
      method: 'POST', path: '/api/properties', body: '{}',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'compress', Cookie: cookie, [CSRF_HEADER]: 'housr-dashboard' }
    });
    assert.equal(response.status, 415);
    assert.equal(typeof JSON.parse(response.text).error, 'string');
  });
});

describe('upstream errors map to 400 / 502 / 504', () => {
  test('business rejection on write → 400 with the upstream message', async () => {
    const local = await startApp({ upstream: () => jsonResponse({ ok: false, error: 'Property already exists' }) });
    try {
      const c = await local.signIn();
      const body = await assertJsonError(await local.request('/api/properties', { method: 'POST', cookie: c, body: { property_name: 'a', city: 'b' } }), 400);
      assert.equal(body.error, 'Property already exists');
    } finally {
      await local.close();
    }
  });

  test('upstream 500 → 502; timeout → 504', async () => {
    const broken = await startApp({ upstream: () => new Response('down', { status: 500 }) });
    const slow = await startApp({ upstream: delayed(1_000), appsScriptTimeoutMs: 40 });
    try {
      const body = await assertJsonError(await broken.request('/api/properties', { cookie: await broken.signIn() }), 502);
      assert.equal(body.error, 'Could not reach the pricing data source.');
      const timeout = await assertJsonError(await slow.request('/api/pricing', { cookie: await slow.signIn() }), 504);
      assert.equal(timeout.error, 'The pricing data source took too long to respond.');
    } finally {
      await broken.close();
      await slow.close();
    }
  });

  test('null / non-array upstream data falls back to [] or {}', async () => {
    const local = await startApp({ upstream: () => jsonResponse({ ok: true, data: null }) });
    try {
      const c = await local.signIn();
      assert.deepEqual(await (await local.request('/api/properties', { cookie: c })).json(), []);
      assert.deepEqual(await (await local.request('/api/pricing', { cookie: c })).json(), []);
      assert.deepEqual(await (await local.request('/api/trends?property=x&site=housr', { cookie: c })).json(), {});
      assert.deepEqual(await (await local.request('/api/reviews', { cookie: c })).json(), []);
      assert.deepEqual(await (await local.request('/api/reviews/log', { cookie: c })).json(), []);
      assert.deepEqual(await (await local.request('/api/ratings/history?site=goibibo&from=2026-01-01', { cookie: c })).json(), []);
    } finally {
      await local.close();
    }
  });

  test('history filters tolerate rows with missing / odd fields', async () => {
    const rows = [{ property: null, city: undefined, first_seen: 12345 }, { property: 'P', city: 'C', site: 'goibibo', first_seen: '2026-01-02T00:00:00Z' }, 'junk', null];
    const local = await startApp({ upstream: () => jsonResponse({ ok: true, data: rows.filter(r => r && typeof r === 'object') }) });
    try {
      const c = await local.signIn();
      const response = await local.request('/api/reviews/log?property=p&city=c&site=goibibo&from=2026-01-01&to=2026-01-02', { cookie: c });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).length, 1);
    } finally {
      await local.close();
    }
  });
});

describe('404 and unknown routes', () => {
  test('unknown /api route: 401 without session, 404 {error} with session', async () => {
    await assertJsonError(await ctx.request('/api/nope'), 401);
    const body = await assertJsonError(await ctx.request('/api/nope', { cookie }), 404);
    assert.equal(body.error, 'Not found');
  });

  test('non-/api paths → 404 JSON (no HTML, no stack trace)', async () => {
    for (const path of ['/', '/index.html', '/.env', '/backend/.env', '/server.js', '/node_modules/express/package.json']) {
      const response = await ctx.request(path);
      await assertJsonError(response, 404);
    }
  });

  test('PATCH is not routed (CSRF still applies first)', async () => {
    await assertJsonError(await ctx.request('/api/properties/abc', { method: 'PATCH', cookie, body: {} }), 404);
    await assertJsonError(await ctx.request('/api/properties/abc', { method: 'PATCH', cookie, body: {}, csrf: false }), 403);
  });
});

describe('CORS', () => {
  for (const [method, path] of ROUTES) {
    test(`${method} ${path}: allowed origin gets credentials CORS, unknown origin gets none`, async () => {
      const allowed = await ctx.request(path, { method, cookie, headers: { Origin: ORIGIN } });
      assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);
      assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
      assert.match(allowed.headers.get('vary') || '', /Origin/);

      const unknown = await ctx.request(path, { method, cookie, headers: { Origin: EVIL_ORIGIN } });
      assert.equal(unknown.headers.get('access-control-allow-origin'), null);
      assert.equal(unknown.headers.get('access-control-allow-credentials'), null);
    });

    test(`OPTIONS ${path} preflight (${method})`, async () => {
      const preflight = await ctx.request(path, {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'content-type,x-requested-with' }
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), ORIGIN);
      assert.match(preflight.headers.get('access-control-allow-methods'), new RegExp(method));
      assert.match(preflight.headers.get('access-control-allow-headers'), /X-Requested-With/i);
      assert.equal(preflight.headers.get('access-control-max-age'), '3600');

      const evil = await ctx.request(path, {
        method: 'OPTIONS',
        headers: { Origin: EVIL_ORIGIN, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'x-requested-with' }
      });
      assert.equal(evil.headers.get('access-control-allow-origin'), null, 'browser will block the real request');
    });
  }

  test('origin matching is exact (no suffix / prefix / case / null tricks)', async () => {
    for (const origin of [`${ORIGIN}.evil.com`, `${ORIGIN}:443`, ORIGIN.toUpperCase(), 'null', `${ORIGIN}/`, ORIGIN.replace('https', 'http')]) {
      const response = await ctx.request('/api/health', { headers: { Origin: origin } });
      assert.equal(response.headers.get('access-control-allow-origin'), null, origin);
    }
  });
});

describe('rate limiting', () => {
  test('draft-7 RateLimit and RateLimit-Policy headers; 429 {error} after the limit', async () => {
    const local = await startApp({ requestLimit: 3 });
    try {
      const first = await local.request('/api/health');
      assert.match(first.headers.get('ratelimit'), /^limit=3, remaining=2, reset=\d+$/);
      assert.match(first.headers.get('ratelimit-policy'), /^3;w=900$/);
      assert.equal(first.headers.get('x-ratelimit-limit'), null, 'legacy headers are off');
      await local.request('/api/health');
      await local.request('/api/properties');
      const limited = await local.request('/api/health');
      const body = await assertJsonError(limited, 429);
      assert.match(body.error, /Too many requests/);
      assert.match(limited.headers.get('ratelimit'), /remaining=0/);
      assert.ok(Number(limited.headers.get('retry-after')) > 0);
    } finally {
      await local.close();
    }
  });

  test('preflight OPTIONS is answered before the limiter (does not consume quota)', async () => {
    const local = await startApp({ requestLimit: 1 });
    try {
      for (let i = 0; i < 5; i += 1) {
        const response = await local.request('/api/health', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' } });
        assert.equal(response.status, 204);
      }
      assert.equal((await local.request('/api/health')).status, 200);
    } finally {
      await local.close();
    }
  });

  test('login limiter: failed attempts count, successful ones do not', async () => {
    const local = await startApp({ authAttemptLimit: 3 });
    try {
      for (let i = 0; i < 5; i += 1) assert.equal((await local.login()).status, 200, 'success does not consume');
      for (let i = 0; i < 3; i += 1) assert.equal((await local.login(USER_ID, 'wrong')).status, 401);
      const limited = await local.login();
      const body = await assertJsonError(limited, 429);
      assert.match(body.error, /Too many attempts/);
      assert.match(limited.headers.get('ratelimit-policy'), /^3;w=900$/);
      clockForward(local, 15 * 60 * 1000 + 1000);
    } finally {
      await local.close();
    }
  });

  test('a wrong ID counts toward the login limiter like a wrong password', async () => {
    const local = await startApp({ authAttemptLimit: 2 });
    try {
      await assertJsonError(await local.login('someone-else'), 401);
      await assertJsonError(await local.login(USER_ID, 'wrong'), 401);
      await assertJsonError(await local.login(), 429);
    } finally {
      await local.close();
    }
  });

  test('mutation limiter: 60 writes per 15 minutes', async () => {
    const local = await startApp();
    try {
      const c = await local.signIn();
      for (let i = 0; i < 60; i += 1) {
        const response = await local.request('/api/properties/p1', { method: 'DELETE', cookie: c });
        assert.equal(response.status, 200, `write ${i + 1}`);
      }
      const body = await assertJsonError(await local.request('/api/properties/p1', { method: 'DELETE', cookie: c }), 429);
      assert.match(body.error, /Too many property changes/);
      assert.equal((await local.request('/api/properties', { cookie: c })).status, 200, 'reads still work');
    } finally {
      await local.close();
    }
  });
});

function clockForward(local, ms) {
  local.clock.now += ms;
}

describe('sessions', () => {
  test('cookie attributes outside production: HttpOnly, SameSite=Lax, Path=/, Max-Age 8h, not Secure', async () => {
    const local = await startApp();
    try {
      const login = await local.login();
      const header = login.headers.getSetCookie().find(v => v.startsWith(`${SESSION_COOKIE}=`));
      assert.match(header, /HttpOnly/);
      assert.match(header, /SameSite=Lax/);
      assert.match(header, /Path=\//);
      assert.match(header, /Max-Age=28800/);
      assert.doesNotMatch(header, /Secure/);
    } finally {
      await local.close();
    }
  });

  test('a request that arrived over https (x-forwarded-proto, as on Vercel) gets the same Secure, SameSite=None, Partitioned cookie even outside production', async () => {
    const local = await startApp();
    try {
      const login = await local.request('/api/auth/login', { method: 'POST', body: { user_id: USER_ID, password: PASSWORD }, headers: { 'X-Forwarded-Proto': 'https' } });
      assert.equal(login.status, 200);
      const header = login.headers.getSetCookie().find(v => v.startsWith(`${SESSION_COOKIE}=`));
      assert.match(header, /Secure/);
      assert.match(header, /SameSite=None/);
      assert.match(header, /Partitioned/);
      // plain http: Lax, not Secure (SameSite=None without Secure would be dropped)
      const plain = await local.login();
      const lax = plain.headers.getSetCookie().find(v => v.startsWith(`${SESSION_COOKIE}=`));
      assert.match(lax, /SameSite=Lax/);
      assert.doesNotMatch(lax, /Secure|Partitioned/);
    } finally {
      await local.close();
    }
  });

  test('production cookies are Secure, SameSite=None and Partitioned (so the founder-dashboard frame can sign in)', async () => {
    const local = await startApp({ envOverrides: { NODE_ENV: 'production' } });
    try {
      const login = await local.login();
      const header = login.headers.getSetCookie().find(v => v.startsWith(`${SESSION_COOKIE}=`));
      assert.match(header, /Secure/);
      assert.match(header, /SameSite=None/);
      assert.match(header, /Partitioned/);
      assert.match(header, /HttpOnly/);
    } finally {
      await local.close();
    }
  });

  test('cookie is refreshed only after 5 minutes of activity', async () => {
    const local = await startApp();
    try {
      const c = await local.signIn();
      clockForward(local, 5 * 60 * 1000);
      assert.equal(sessionCookieFrom(await local.request('/api/auth/me', { cookie: c })), null, 'not refreshed at exactly 5 min');
      clockForward(local, 1000);
      const refreshed = sessionCookieFrom(await local.request('/api/auth/me', { cookie: c }));
      assert.ok(refreshed, 'refreshed after 5 min');
      assert.notEqual(refreshed, c);
    } finally {
      await local.close();
    }
  });

  test('idle expiry: valid at 8h - 1s, rejected at 8h, and the cookie is cleared', async () => {
    const local = await startApp();
    try {
      const c = await local.signIn();
      const start = local.clock.now;
      local.clock.now = start + 8 * 3600 * 1000 - 1000;
      assert.equal((await local.request('/api/auth/me', { cookie: c })).status, 200);
      local.clock.now = start + 8 * 3600 * 1000;
      const expired = await local.request('/api/auth/me', { cookie: c });
      await assertJsonError(expired, 401);
      assert.match(expired.headers.getSetCookie().join(';'), new RegExp(`${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`));
    } finally {
      await local.close();
    }
  });

  test('absolute expiry: 7 days after sign-in even with continuous activity', async () => {
    const local = await startApp();
    try {
      let c = await local.signIn();
      const iat = Math.floor(local.clock.now / 1000) * 1000;
      for (let hours = 7; hours <= 161; hours += 7) {
        local.clock.now = iat + hours * 3600 * 1000;
        const response = await local.request('/api/auth/me', { cookie: c });
        assert.equal(response.status, 200, `hour ${hours}`);
        c = sessionCookieFrom(response) || c;
      }
      local.clock.now = iat + 7 * 24 * 3600 * 1000 - 1000;
      const last = await local.request('/api/auth/me', { cookie: c });
      assert.equal(last.status, 200);
      c = sessionCookieFrom(last) || c;
      local.clock.now = iat + 7 * 24 * 3600 * 1000;
      await assertJsonError(await local.request('/api/auth/me', { cookie: c }), 401);
    } finally {
      await local.close();
    }
  });

  test('/me returns user_id and created_at only', async () => {
    const body = await (await ctx.request('/api/auth/me', { cookie })).json();
    assert.deepEqual(Object.keys(body).sort(), ['created_at', 'user_id']);
    assert.equal(body.user_id, USER_ID);
  });
});

describe('login / logout', () => {
  const badLogins = [
    undefined, {}, { user_id: USER_ID }, { password: PASSWORD }, { user_id: '', password: PASSWORD }, { user_id: '   ', password: PASSWORD },
    { user_id: USER_ID, password: '' }, { user_id: 12345678, password: PASSWORD }, { user_id: USER_ID, password: 123 },
    { user_id: [USER_ID], password: PASSWORD }, { user_id: { $gt: '' }, password: PASSWORD },
    { user_id: USER_ID, password: 'x'.repeat(257) }, { user_id: 'x'.repeat(101), password: PASSWORD }, []
  ];
  for (const body of badLogins) {
    test(`login ${JSON.stringify(body)?.slice(0, 50)} → 400`, async () => {
      const response = await ctx.request('/api/auth/login', { method: 'POST', body });
      const json = await assertJsonError(response, 400);
      assert.equal(json.error, 'Enter your ID and password.');
      assert.equal(sessionCookieFrom(response), null);
    });
  }

  test('login with a 256-character password is checked (401), 257 is rejected early (400)', async () => {
    await assertJsonError(await ctx.login(USER_ID, 'x'.repeat(256)), 401);
    await assertJsonError(await ctx.login(USER_ID, 'x'.repeat(257)), 400);
  });

  test('wrong ID and wrong password get the same 401 message and no cookie', async () => {
    const wrongPassword = await ctx.login(USER_ID, 'nope');
    const wrongId = await ctx.login('not-the-admin');
    const a = await assertJsonError(wrongPassword, 401);
    const b = await assertJsonError(wrongId, 401);
    assert.equal(a.error, 'ID or password is incorrect.');
    assert.equal(a.error, b.error);
    assert.equal(sessionCookieFrom(wrongPassword), null);
    assert.equal(sessionCookieFrom(wrongId), null);
  });

  test('the ID ignores case and surrounding spaces; the password does not', async () => {
    assert.equal((await ctx.login(' HOUSR-Admin ')).status, 200);
    assert.equal((await ctx.login(USER_ID, PASSWORD.toUpperCase())).status, 401);
    assert.equal((await ctx.login(USER_ID, ` ${PASSWORD}`)).status, 401);
  });

  test('older setups: AUTH_PHONE still works as the ID, with local phone formatting and the old "phone" field', async () => {
    const local = await startApp({ envOverrides: { AUTH_USER_ID: undefined, AUTH_PHONE: PHONE } });
    try {
      for (const id of ['9999900000', '919999900000', '+91 99999 00000', '99999-00000']) {
        assert.equal((await local.login(id)).status, 200, id);
      }
      const legacy = await local.request('/api/auth/login', { method: 'POST', body: { phone: PHONE, password: PASSWORD } });
      assert.equal(legacy.status, 200);
      const me = await (await local.request('/api/auth/me', { cookie: sessionCookieFrom(legacy) })).json();
      assert.equal(me.user_id, PHONE);
    } finally {
      await local.close();
    }
  });

  test('login success: body shape and a session cookie in one step', async () => {
    const response = await ctx.login();
    assert.deepEqual(await response.json(), { ok: true, message: 'Signed in' });
    assert.ok(sessionCookieFrom(response));
  });

  test('the old two-step /api/auth/verify route is gone (401 signed out, 404 signed in)', async () => {
    await assertJsonError(await ctx.request('/api/auth/verify', { method: 'POST', body: { challenge_id: 'x', code: '123456' } }), 401);
    await assertJsonError(await ctx.request('/api/auth/verify', { method: 'POST', cookie, body: {} }), 404);
  });

  test('logout: works without a session, clears the cookie, needs the CSRF header', async () => {
    const response = await ctx.request('/api/auth/logout', { method: 'POST' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, message: 'Signed out' });
    assert.match(response.headers.getSetCookie().join(';'), new RegExp(`${SESSION_COOKIE}=;`));
    await assertJsonError(await ctx.request('/api/auth/logout', { method: 'POST', csrf: false }), 403);
  });

  test('full journey: login → me → data → write → logout → 401 without cookie', async () => {
    const local = await startApp();
    try {
      const login = await local.login(' Housr-Admin ');
      assert.equal(login.status, 200);
      assert.deepEqual(await login.json(), { ok: true, message: 'Signed in' });
      const c = sessionCookieFrom(login);
      assert.equal((await (await local.request('/api/auth/me', { cookie: c })).json()).user_id, USER_ID);
      assert.equal((await local.request('/api/pricing?site=housr', { cookie: c })).status, 200);
      assert.equal((await local.request('/api/properties', { method: 'POST', cookie: c, body: { property_name: 'A', city: 'B' } })).status, 201);
      const logout = await local.request('/api/auth/logout', { method: 'POST', cookie: c });
      assert.equal(logout.status, 200);
      // The browser drops the cookie; without it the API answers 401.
      await assertJsonError(await local.request('/api/auth/me'), 401);
    } finally {
      await local.close();
    }
  });
});

describe('misconfiguration → 503 everywhere except health (which reports 503 itself)', () => {
  let broken;
  before(async () => {
    broken = await startApp({ env: { NODE_ENV: 'test', AUTH_USER_ID: USER_ID } });
  });
  after(() => broken.close());

  for (const [method, path] of ROUTES) {
    test(`${method} ${path} → 503`, async () => {
      const response = await broken.request(path, { method, body: method === 'GET' ? undefined : {} });
      assert.equal(response.status, 503);
      const body = await response.json();
      if (path === '/api/health') {
        assert.equal(body.ok, false);
      } else {
        assert.equal(body.error, 'Service is not configured yet.');
      }
      assert.doesNotMatch(JSON.stringify(body), /APPS_SCRIPT|AUTH_|SESSION/);
    });
  }

  test('no upstream calls are ever made', () => assert.equal(broken.calls.length, 0));
});
