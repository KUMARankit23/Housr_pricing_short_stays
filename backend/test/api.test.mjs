import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createApp, loadConfig, SESSION_COOKIE, CSRF_HEADER, CSRF_HEADER_VALUE } from '../app.js';
import { hashPassword } from '../lib/password.js';
import { createToken, readToken } from '../lib/tokens.js';

const USER_ID = 'housr-admin';
const PHONE = '+919999900000';
const PASSWORD = 'correct horse battery staple';
const DASHBOARD_ORIGIN = 'https://dashboard.example.com';

let server;
let baseUrl;
let clock;
let env;
let appsScriptCalls;

function stubFetch(url, init = {}) {
  appsScriptCalls.push({ url: String(url), init });
  const body = init.method === 'POST'
    ? { ok: true, data: { echoed: JSON.parse(init.body).action } }
    : { ok: true, data: [{ property: 'Test', site: 'housr' }] };
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

before(async () => {
  env = {
    NODE_ENV: 'test',
    APPS_SCRIPT_URL: 'https://script.google.com/macros/s/test/exec',
    APPS_SCRIPT_TOKEN: 'test-token-1234567890',
    AUTH_USER_ID: USER_ID,
    AUTH_PASSWORD_HASH: await hashPassword(PASSWORD),
    AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    FRONTEND_ORIGINS: DASHBOARD_ORIGIN
  };
  const config = loadConfig(env);
  assert.deepEqual(config.problems, []);

  clock = { now: Date.UTC(2026, 0, 1, 12, 0, 0) };
  const app = createApp(config, {
    fetchImpl: stubFetch,
    now: () => clock.now,
    requestLimit: 10_000,
    authAttemptLimit: 10_000
  });
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise(resolve => server.close(resolve)));

beforeEach(() => {
  appsScriptCalls = [];
  clock.now += 10 * 60 * 1000;
});

function request(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (cookie) finalHeaders.Cookie = cookie;
  if (method !== 'GET' && !(CSRF_HEADER in finalHeaders)) finalHeaders[CSRF_HEADER] = CSRF_HEADER_VALUE;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: finalHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual'
  });
}

function sessionCookieFrom(response) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return header ? header.split(';')[0] : null;
}

async function signIn() {
  const login = await request('/api/auth/login', { method: 'POST', body: { user_id: USER_ID, password: PASSWORD } });
  assert.equal(login.status, 200);
  const cookie = sessionCookieFrom(login);
  assert.ok(cookie, 'session cookie is set');
  return cookie;
}

// ---------------------------------------------------------------------------
// Unit: tokens
// ---------------------------------------------------------------------------

test('signed tokens reject tampering, wrong purpose and expiry', () => {
  const secret = crypto.randomBytes(32).toString('hex');
  const token = createToken(secret, 'session', { sub: 'a', exp: 2000 });
  assert.equal(readToken(secret, 'session', token, 1000).sub, 'a');
  assert.equal(readToken(secret, 'challenge', token, 1000), null);
  assert.equal(readToken(secret, 'session', token, 2000), null);
  const [v, body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'b', exp: 2000 })).toString('base64url');
  assert.equal(readToken(secret, 'session', `${v}.${forged}.${sig}`, 1000), null);
  assert.equal(readToken(secret, 'session', `${v}.${body}.x`, 1000), null);
  assert.equal(readToken(secret, 'session', 'garbage', 1000), null);
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('missing configuration answers 503 everywhere and does not leak variable names', async () => {
  const app = createApp(loadConfig({ NODE_ENV: 'production' }));
  const local = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const url = `http://127.0.0.1:${local.address().port}`;
    const health = await fetch(`${url}/api/health`);
    assert.equal(health.status, 503);
    assert.doesNotMatch(await health.text(), /APPS_SCRIPT|AUTH_/);
    const data = await fetch(`${url}/api/properties`);
    assert.equal(data.status, 503);
  } finally {
    await new Promise(resolve => local.close(resolve));
  }
});

test('health check is public and reveals no configuration details', async () => {
  const response = await request('/api/health');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.configuration, undefined);
});

// ---------------------------------------------------------------------------
// Deny by default
// ---------------------------------------------------------------------------

for (const [method, path] of [
  ['GET', '/api/auth/me'],
  ['GET', '/api/properties'],
  ['GET', '/api/pricing'],
  ['GET', '/api/trends?property=x&site=housr'],
  ['GET', '/api/reviews'],
  ['GET', '/api/reviews/log'],
  ['GET', '/api/ratings/history'],
  ['POST', '/api/properties'],
  ['PUT', '/api/properties/abc'],
  ['DELETE', '/api/properties/abc'],
  ['GET', '/api/does-not-exist']
]) {
  test(`${method} ${path} without a session → 401`, async () => {
    const response = await request(path, { method, body: method === 'GET' ? undefined : {} });
    assert.equal(response.status, 401);
    assert.equal(appsScriptCalls.length, 0);
  });
}

test('removed debug endpoints are not reachable', async () => {
  for (const path of ['/api/auth/otp', '/api/auth/debug-session']) {
    const response = await request(path);
    assert.equal(response.status, 401, path);
  }
});

test('garbage and forged session cookies → 401', async () => {
  const garbage = await request('/api/properties', { cookie: `${SESSION_COOKIE}=not-a-token` });
  assert.equal(garbage.status, 401);

  const forged = createToken(crypto.randomBytes(32).toString('hex'), 'session', {
    sub: PHONE, iat: 0, seen: 0, exp: Math.floor(clock.now / 1000) + 3600
  });
  const forgedResponse = await request('/api/properties', { cookie: `${SESSION_COOKIE}=${forged}` });
  assert.equal(forgedResponse.status, 401);
});

// ---------------------------------------------------------------------------
// Sign-in flow
// ---------------------------------------------------------------------------

test('wrong password or ID → 401 with the same message', async () => {
  const wrongPassword = await request('/api/auth/login', { method: 'POST', body: { user_id: USER_ID, password: 'nope' } });
  const wrongId = await request('/api/auth/login', { method: 'POST', body: { user_id: 'someone', password: PASSWORD } });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongId.status, 401);
  assert.deepEqual(await wrongPassword.json(), await wrongId.json());
});

test('login response never echoes the password or secrets', async () => {
  const login = await request('/api/auth/login', { method: 'POST', body: { user_id: USER_ID, password: PASSWORD } });
  assert.equal(login.status, 200);
  const text = await login.text();
  assert.doesNotMatch(text, new RegExp(PASSWORD));
  assert.doesNotMatch(text, new RegExp(env.AUTH_SESSION_SECRET));
});

test('full sign-in: ID + password → session → /me → logout', async () => {
  const cookie = await signIn();

  const me = await request('/api/auth/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user_id, USER_ID);

  const data = await request('/api/properties', { cookie });
  assert.equal(data.status, 200);
  assert.equal(appsScriptCalls.length, 1);

  const logout = await request('/api/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.getSetCookie().join(';'), new RegExp(`${SESSION_COOKIE}=;`));
});

test('session cookie is HttpOnly and SameSite=Lax', async () => {
  const login = await request('/api/auth/login', { method: 'POST', body: { user_id: USER_ID, password: PASSWORD } });
  const header = login.headers.getSetCookie().join(';');
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Lax/i);
});

test('idle session expires after 8 hours; activity keeps it alive', async () => {
  let cookie = await signIn();

  clock.now += 6 * 60 * 60 * 1000;
  const active = await request('/api/auth/me', { cookie });
  assert.equal(active.status, 200);
  cookie = sessionCookieFrom(active) || cookie;

  clock.now += 6 * 60 * 60 * 1000;
  assert.equal((await request('/api/auth/me', { cookie })).status, 200, 'refreshed session still valid');

  clock.now += 9 * 60 * 60 * 1000;
  assert.equal((await request('/api/auth/me', { cookie })).status, 401, 'idle session expired');
});

test('session expires after 7 days even with activity', async () => {
  let cookie = await signIn();
  for (let hour = 0; hour < 7 * 24 + 6; hour += 6) {
    clock.now += 6 * 60 * 60 * 1000;
    const response = await request('/api/auth/me', { cookie });
    if (response.status === 401) {
      assert.ok(hour >= 7 * 24 - 12, `expired too early at hour ${hour}`);
      return;
    }
    cookie = sessionCookieFrom(response) || cookie;
  }
  assert.fail('session never expired');
});

// ---------------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------------

test('state-changing request without the CSRF header → 403', async () => {
  const cookie = await signIn();
  const response = await request('/api/properties', {
    method: 'POST',
    cookie,
    body: { property_name: 'X', city: 'Y' },
    headers: { [CSRF_HEADER]: 'nope' }
  });
  assert.equal(response.status, 403);
  assert.equal(appsScriptCalls.length, 0);
});

test('cross-site POST from an unknown origin → 403', async () => {
  const cookie = await signIn();
  const response = await request('/api/properties', {
    method: 'POST',
    cookie,
    body: { property_name: 'X', city: 'Y' },
    headers: { Origin: 'https://evil.example.com', 'Sec-Fetch-Site': 'cross-site' }
  });
  assert.equal(response.status, 403);
});

test('same-origin POST through the dashboard proxy is allowed', async () => {
  const cookie = await signIn();
  const response = await request('/api/properties', {
    method: 'POST',
    cookie,
    body: { property_name: 'New Place', city: 'Pune' },
    headers: { Origin: 'https://some-dashboard.vercel.app', 'Sec-Fetch-Site': 'same-origin' }
  });
  assert.equal(response.status, 201);
});

test('unknown origins get no CORS headers', async () => {
  const response = await request('/api/health', { headers: { Origin: 'https://evil.example.com' } });
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  const allowed = await request('/api/health', { headers: { Origin: DASHBOARD_ORIGIN } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), DASHBOARD_ORIGIN);
});

// ---------------------------------------------------------------------------
// Data routes
// ---------------------------------------------------------------------------

test('writes send the token in the POST body, not the URL', async () => {
  const cookie = await signIn();
  const response = await request('/api/properties/abc-123', { method: 'PUT', cookie, body: { is_active: false } });
  assert.equal(response.status, 200);
  const call = appsScriptCalls.at(-1);
  assert.doesNotMatch(call.url, /token/);
  const sent = JSON.parse(call.init.body);
  assert.equal(sent.action, 'updateProperty');
  assert.equal(sent.property_id, 'abc-123');
  assert.equal(sent.token, env.APPS_SCRIPT_TOKEN);
  assert.deepEqual(sent.updates, { is_active: false });
});

test('delete sends a JSON body to Apps Script', async () => {
  const cookie = await signIn();
  const response = await request('/api/properties/abc-123', { method: 'DELETE', cookie });
  assert.equal(response.status, 200);
  assert.equal(JSON.parse(appsScriptCalls.at(-1).init.body).action, 'deleteProperty');
});

test('invalid input → 400 before calling Apps Script', async () => {
  const cookie = await signIn();
  const cases = [
    ['/api/pricing?site=amazon', 'GET'],
    ['/api/pricing?fromDate=yesterday', 'GET'],
    ['/api/trends?property=x', 'GET'],
    ['/api/properties/abc', 'PUT', { role: 'admin' }],
    ['/api/properties/abc', 'PUT', { housr_url: 'javascript:alert(1)' }],
    ['/api/properties', 'POST', { property_name: '' }]
  ];
  for (const [path, method, body] of cases) {
    const response = await request(path, { method, cookie, body });
    assert.equal(response.status, 400, `${method} ${path}`);
  }
  assert.equal(appsScriptCalls.length, 0);
});

test('Apps Script failures do not leak internal details', async () => {
  const config = loadConfig(env);
  const app = createApp(config, {
    fetchImpl: () => Promise.resolve(new Response('{"ok":false,"error":"bad token"}', { status: 200 })),
    now: () => clock.now
  });
  const local = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const cookie = await signIn();
    const response = await fetch(`http://127.0.0.1:${local.address().port}/api/properties/abc`, {
      method: 'DELETE',
      headers: { Cookie: cookie, [CSRF_HEADER]: CSRF_HEADER_VALUE }
    });
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /token/i);
  } finally {
    await new Promise(resolve => local.close(resolve));
  }
});

test('reviews endpoint returns the Apps Script snapshot for signed-in users', async () => {
  const cookie = await signIn();
  const response = await request('/api/reviews', { cookie });
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(await response.json()));
  assert.match(appsScriptCalls.at(-1).url, /action=reviews/);
});

test('reviews endpoint also accepts a bare array from Apps Script', async () => {
  const config = loadConfig(env);
  const app = createApp(config, {
    fetchImpl: () => Promise.resolve(new Response('[{"property":"P","site":"goibibo","rating":4.1,"reviews":[]}]', { status: 200 })),
    now: () => clock.now
  });
  const local = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const cookie = await signIn();
    const response = await fetch(`http://127.0.0.1:${local.address().port}/api/reviews`, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    assert.equal((await response.json())[0].rating, 4.1);
  } finally {
    await new Promise(resolve => local.close(resolve));
  }
});

test('review log and rating history: filtered by property, site and date; bad input rejected', async () => {
  const rows = {
    reviewLog: [
      { review_id: 'go-1', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', first_seen: '2026-12-08T08:00:00.000Z' },
      { review_id: 'ma-2', property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', first_seen: '2026-12-01T08:00:00.000Z' },
      { review_id: 'go-3', property: 'Vizag', city: 'Vizag', site: 'goibibo', first_seen: '2026-12-08T08:00:00.000Z' }
    ],
    ratingHistory: [
      { captured_at: '2026-12-08T07:30:00.000Z', property: 'Vizag', city: 'Vizag', site: 'goibibo', rating: 3.7 }
    ]
  };
  const config = loadConfig(env);
  const app = createApp(config, {
    fetchImpl: (url) => Promise.resolve(new Response(JSON.stringify({ ok: true, data: rows[new URL(url).searchParams.get('action')] || [] }), { status: 200 })),
    now: () => clock.now
  });
  const local = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const cookie = await signIn();
    const get = (p) => fetch(`http://127.0.0.1:${local.address().port}${p}`, { headers: { Cookie: cookie } });
    assert.equal((await (await get('/api/reviews/log')).json()).length, 3);
    assert.deepEqual((await (await get('/api/reviews/log?property=housr%20wakad&site=goibibo')).json()).map(r => r.review_id), ['go-1']);
    assert.deepEqual((await (await get('/api/reviews/log?from=2026-12-05&to=2026-12-08')).json()).map(r => r.review_id), ['go-1', 'go-3']);
    assert.deepEqual((await (await get('/api/reviews/log?city=Vizag')).json()).map(r => r.review_id), ['go-3']);
    assert.equal((await (await get('/api/ratings/history?site=goibibo')).json())[0].rating, 3.7);
    assert.equal((await get('/api/reviews/log?site=amazon')).status, 400);
    assert.equal((await get('/api/ratings/history?from=yesterday')).status, 400);
  } finally {
    await new Promise(resolve => local.close(resolve));
  }
});
