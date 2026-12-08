/**
 * Security / penetration tests. Each test states the attack and the expected defence.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import zlib from 'zlib';
import { createToken } from '../lib/tokens.js';
import {
  startApp, sessionCookieFrom, assertJsonError, captureConsole, median, jsonResponse, delayed,
  PHONE, PASSWORD, ORIGIN, EVIL_ORIGIN, SESSION_COOKIE, CSRF_HEADER, CSRF_HEADER_VALUE
} from './helpers.mjs';

const SQLI = ["' OR '1'='1", "1; DROP TABLE users; --", "' UNION SELECT token FROM secrets --", "admin'--", '" OR ""="'];
const XSS = [
  '<script>alert(1)</script>',
  '"><svg onload=alert(1)>',
  "javascript:alert('x')",
  '<img src=x onerror=alert(document.cookie)>',
  '<script>alert(1)</script>',
  '{{constructor.constructor("alert(1)")()}}'
];

let ctx;
let cookie;

before(async () => {
  ctx = await startApp({ cacheTtlMs: 0 });
  cookie = await ctx.signIn();
});
after(() => ctx.close());
beforeEach(() => { ctx.calls.length = 0; });

function assertSafeJson(response) {
  assert.match(response.headers.get('content-type') || '', /^application\/json; charset=utf-8$/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
}

describe('injection: SQL / NoSQL / operator objects', () => {
  for (const payload of SQLI) {
    test(`login with SQLi ${JSON.stringify(payload)} → 401, never 200/500`, async () => {
      await assertJsonError(await ctx.login(payload, PASSWORD), 401);
      await assertJsonError(await ctx.login(PHONE, payload), 401);
    });
  }

  test('NoSQL operator objects in login → 400', async () => {
    for (const body of [
      { phone: { $gt: '' }, password: { $gt: '' } },
      { phone: PHONE, password: { $ne: null } },
      { phone: { $regex: '.*' }, password: PASSWORD }
    ]) {
      await assertJsonError(await ctx.request('/api/auth/login', { method: 'POST', body }), 400);
    }
  });

  test('NoSQL operator objects in query strings and bodies → 400, upstream untouched', async () => {
    for (const path of ['/api/pricing?property[$gt]=', '/api/pricing?site[$ne]=x', '/api/trends?property[$regex]=.*&site=housr', '/api/reviews/log?city[$gt]=']) {
      await assertJsonError(await ctx.request(path, { cookie }), 400);
    }
    await assertJsonError(await ctx.request('/api/properties', { method: 'POST', cookie, body: { property_name: { $gt: '' }, city: 'x' } }), 400);
    await assertJsonError(await ctx.request('/api/properties/p', { method: 'PUT', cookie, body: { notes: { $set: { x: 1 } } } }), 400);
    assert.equal(ctx.calls.length, 0);
  });

  test('SQLi strings in filters are forwarded only as URL-encoded query values', async () => {
    for (const payload of SQLI) {
      const response = await ctx.request(`/api/pricing?property=${encodeURIComponent(payload)}`, { cookie });
      assert.equal(response.status, 200);
      assert.equal(new URL(ctx.calls.at(-1).url).searchParams.get('property'), payload.trim());
      assert.equal(new URL(ctx.calls.at(-1).url).searchParams.get('action'), 'pricing', 'cannot inject a second action');
    }
  });

  test('parameter smuggling: &action= / &token= inside a value cannot change the upstream action', async () => {
    const response = await ctx.request(`/api/pricing?property=${encodeURIComponent('x&action=deleteProperty&token=evil')}`, { cookie });
    assert.equal(response.status, 200);
    const sent = new URL(ctx.calls.at(-1).url).searchParams;
    assert.deepEqual(sent.getAll('action'), ['pricing']);
    assert.deepEqual(sent.getAll('token'), [ctx.env.APPS_SCRIPT_TOKEN]);
  });
});

describe('prototype pollution', () => {
  const bodies = [
    '{"__proto__":{"polluted":"yes"},"phone":"x","password":"y"}',
    '{"constructor":{"prototype":{"polluted":"yes"}},"phone":"x","password":"y"}',
    '{"__proto__":{"phone":"+919999900000","password":"correct horse battery staple"}}'
  ];
  for (const raw of bodies) {
    test(`login body ${raw.slice(0, 50)}… does not pollute or authenticate`, async () => {
      const response = await ctx.request('/api/auth/login', { method: 'POST', rawBody: raw });
      assert.ok([400, 401].includes(response.status));
      assert.equal({}.polluted, undefined);
      assert.equal({}.phone, undefined);
    });
  }

  test('write bodies with __proto__ / constructor are rejected or stripped', async () => {
    const put = await ctx.request('/api/properties/p', { method: 'PUT', cookie, rawBody: '{"__proto__":{"is_active":true},"notes":"x"}' });
    await assertJsonError(put, 400);
    const post = await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"property_name":"a","city":"b"}' });
    assert.equal(post.status, 201);
    const sent = JSON.parse(ctx.calls.at(-1).init.body);
    assert.deepEqual(Object.keys(sent).sort(), ['action', 'city', 'property_name', 'token']);
    assert.equal({}.polluted, undefined);
  });

  test('query-string pollution (__proto__[x], constructor[prototype][x]) is ignored by qs', async () => {
    for (const path of ['/api/pricing?__proto__[polluted]=1', '/api/pricing?constructor[prototype][polluted]=1', '/api/pricing?__proto__.polluted=1']) {
      const response = await ctx.request(path, { cookie });
      assert.ok([200, 400].includes(response.status));
    }
    assert.equal({}.polluted, undefined);
    assert.equal(Object.prototype.polluted, undefined);
  });
});

describe('XSS payloads: rejected or returned only as JSON with nosniff', () => {
  for (const payload of XSS) {
    test(`payload ${JSON.stringify(payload).slice(0, 40)}`, async () => {
      const enc = encodeURIComponent(payload);
      const responses = [
        await ctx.request(`/api/pricing?property=${enc}&city=${enc}`, { cookie }),
        await ctx.request(`/api/pricing?site=${enc}`, { cookie }),
        await ctx.request(`/api/trends?property=${enc}&site=housr`, { cookie }),
        await ctx.request(`/api/reviews/log?property=${enc}&city=${enc}`, { cookie }),
        await ctx.request(`/api/ratings/history?from=${enc}`, { cookie }),
        await ctx.request('/api/properties', { method: 'POST', cookie, body: { property_name: payload, city: payload } }),
        await ctx.request('/api/properties/p1', { method: 'PUT', cookie, body: { notes: payload } }),
        await ctx.request('/api/properties/p1', { method: 'PUT', cookie, body: { housr_url: payload } }),
        await ctx.request('/api/properties/p1', { method: 'PUT', cookie, body: { [payload]: 1 } }),
        await ctx.request(`/api/properties/${enc}`, { method: 'DELETE', cookie }),
        await ctx.request('/api/auth/login', { method: 'POST', body: { phone: payload, password: payload } }),
        await ctx.request('/api/auth/verify', { method: 'POST', body: { challenge_id: payload, code: payload } }),
        await ctx.request(`/api/${enc}`, { cookie })
      ];
      for (const response of responses) {
        assertSafeJson(response);
        assert.ok(response.status < 500, `status ${response.status}`);
        assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
      }
    });
  }

  test('upstream data containing HTML is returned as JSON, not rendered', async () => {
    const local = await startApp({ upstream: () => jsonResponse({ ok: true, data: [{ property: '<script>alert(1)</script>' }] }) });
    try {
      const response = await local.request('/api/properties', { cookie: await local.signIn() });
      assertSafeJson(response);
      assert.equal((await response.json())[0].property, '<script>alert(1)</script>');
    } finally {
      await local.close();
    }
  });
});

describe('path traversal on /api/properties/:id', () => {
  const raw = (method, path) => ctx.raw({ method, path, headers: { Cookie: cookie, [CSRF_HEADER]: CSRF_HEADER_VALUE, 'Content-Type': 'application/json' }, body: method === 'PUT' ? '{"notes":"x"}' : undefined });

  for (const path of [
    '/api/properties/..%2F..%2Fetc%2Fpasswd',
    '/api/properties/..%5C..%5Cwindows%5Cwin.ini',
    '/api/properties/%2e%2e%2f%2e%2e%2f',
    '/api/properties/a%00b',
    '/api/properties/%252e%252e%252f',
    '/api/properties/file:%2F%2F%2Fetc%2Fpasswd'
  ]) {
    test(`DELETE/PUT ${path} → 400, upstream never called`, async () => {
      for (const method of ['DELETE', 'PUT']) {
        const response = await raw(method, path);
        assert.equal(response.status, 400, `${method} ${response.text}`);
      }
      assert.equal(ctx.calls.length, 0);
    });
  }

  test('un-encoded ../ segments do not match the route (404)', async () => {
    for (const path of ['/api/properties/../../etc/passwd', '/api/properties/a/b', '/api/properties/./../x']) {
      const response = await raw('DELETE', path);
      assert.ok([401, 404].includes(response.status), `${path} → ${response.status}`);
    }
    assert.equal(ctx.calls.length, 0);
  });

  test('documented: "%2e%2e" decodes to ".." which passes the id pattern; it is only ever sent as a JSON field', async () => {
    const response = await raw('DELETE', '/api/properties/%2e%2e');
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(ctx.calls[0].init.body).property_id, '..');
    assert.equal(ctx.calls[0].url, 'https://script.google.com/macros/s/test/exec', 'never part of the upstream URL');
  });

  test('malformed percent-encoding → 400 (Express decode error), not 500', async () => {
    const response = await raw('DELETE', '/api/properties/%E0%A4%A');
    assert.equal(response.status, 400);
    assert.equal(JSON.parse(response.text).error, 'Bad request.');
  });
});

describe('oversized and malformed bodies', () => {
  test('>20kb JSON → 413 {error}, before authentication', async () => {
    const big = JSON.stringify({ property_name: 'x'.repeat(21 * 1024), city: 'y' });
    const authed = await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: big });
    assert.equal((await assertJsonError(authed, 413)).error, 'Request body is too large.');
    await assertJsonError(await ctx.request('/api/auth/login', { method: 'POST', rawBody: big }), 413);
    assert.equal(ctx.calls.length, 0);
  });

  test('just under 20kb is parsed (then validated)', async () => {
    const body = JSON.stringify({ property_name: 'x'.repeat(19 * 1024), city: 'y' });
    await assertJsonError(await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: body }), 400);
  });

  test('gzip bomb: 1 MB of JSON compressed to ~1 kB → 413 (limit applies after inflation)', async () => {
    const bomb = zlib.gzipSync(JSON.stringify({ notes: 'a'.repeat(1024 * 1024) }));
    assert.ok(bomb.length < 5_000);
    const response = await ctx.raw({
      method: 'PUT', path: '/api/properties/p', body: bomb,
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', Cookie: cookie, [CSRF_HEADER]: CSRF_HEADER_VALUE }
    });
    assert.equal(response.status, 413);
  });

  test('lying Content-Length → 400, not a hang or 500', async () => {
    const response = await ctx.raw({
      method: 'POST', path: '/api/auth/login', body: '{"phone":"x"}',
      headers: { 'Content-Type': 'application/json', 'Content-Length': '5', [CSRF_HEADER]: CSRF_HEADER_VALUE }
    }).catch(err => ({ status: 'socket', err }));
    assert.ok(response.status === 400 || response.status === 'socket', String(response.status));
  });

  test('deeply nested JSON does not crash the server', async () => {
    const deep = `${'['.repeat(5000)}${']'.repeat(5000)}`;
    const response = await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: deep });
    assert.ok([400, 413].includes(response.status));
    assert.equal((await ctx.request('/api/health')).status, 200);
  });
});

describe('CSRF', () => {
  const writes = [
    ['POST', '/api/auth/login', { phone: PHONE, password: PASSWORD }],
    ['POST', '/api/auth/verify', {}],
    ['POST', '/api/auth/logout', undefined],
    ['POST', '/api/properties', { property_name: 'a', city: 'b' }],
    ['PUT', '/api/properties/p', { notes: 'x' }],
    ['DELETE', '/api/properties/p', undefined]
  ];

  for (const [method, path, body] of writes) {
    test(`${method} ${path}: missing / wrong X-Requested-With → 403`, async () => {
      for (const headers of [{}, { [CSRF_HEADER]: 'XMLHttpRequest' }, { [CSRF_HEADER]: 'HOUSR-DASHBOARD' }, { [CSRF_HEADER]: '' }]) {
        const response = await ctx.request(path, { method, cookie, body, headers, csrf: false });
        await assertJsonError(response, 403);
      }
      assert.equal(ctx.calls.length, 0);
    });

    test(`${method} ${path}: cross-site / same-site request from an unknown Origin → 403`, async () => {
      for (const site of ['cross-site', 'same-site']) {
        const response = await ctx.request(path, { method, cookie, body, headers: { Origin: EVIL_ORIGIN, 'Sec-Fetch-Site': site } });
        const json = await assertJsonError(response, 403);
        assert.equal(json.message, 'Origin not allowed.');
      }
      assert.equal(ctx.calls.length, 0);
    });
  }

  test('cross-site from an allowed dashboard origin is accepted', async () => {
    const response = await ctx.request('/api/properties/p', { method: 'DELETE', cookie, headers: { Origin: ORIGIN, 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(response.status, 200);
  });

  test('Sec-Fetch-Site: none (user-typed / bookmarks) with an unknown Origin passes the Origin check', async () => {
    const response = await ctx.request('/api/properties/p', { method: 'DELETE', cookie, headers: { Origin: EVIL_ORIGIN, 'Sec-Fetch-Site': 'none' } });
    assert.equal(response.status, 200);
  });

  test('documented: unknown Origin without Sec-Fetch-Site passes when the custom header is present (a browser cannot send it cross-origin without a CORS preflight, which unknown origins fail)', async () => {
    const response = await ctx.request('/api/properties/p', { method: 'DELETE', cookie, headers: { Origin: EVIL_ORIGIN } });
    assert.equal(response.status, 200);
  });

  test('GET requests are never state-changing and need no header', async () => {
    assert.equal((await ctx.request('/api/properties', { cookie, headers: { Origin: EVIL_ORIGIN, 'Sec-Fetch-Site': 'cross-site' } })).status, 200);
  });
});

describe('session cookie attacks', () => {
  const now = () => Math.floor(ctx.clock.now / 1000);

  test('forged with another secret → 401 and cookie cleared', async () => {
    const forged = createToken(crypto.randomBytes(32).toString('hex'), 'session', { sub: PHONE, iat: now(), seen: now(), exp: now() + 3600 });
    const response = await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${forged}` });
    await assertJsonError(response, 401);
    assert.match(response.headers.getSetCookie().join(';'), new RegExp(`${SESSION_COOKIE}=;`));
  });

  test('signed with the right secret but for another phone → 401', async () => {
    const other = createToken(ctx.env.AUTH_SESSION_SECRET, 'session', { sub: '+910000000000', iat: now(), seen: now(), exp: now() + 3600 });
    await assertJsonError(await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${other}` }), 401);
  });

  test('a login challenge token cannot be used as a session (purpose separation)', async () => {
    const challengeId = await ctx.challenge();
    await assertJsonError(await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${challengeId}` }), 401);
  });

  test('a session token cannot be used as a login challenge', async () => {
    const value = cookie.split('=')[1];
    await assertJsonError(await ctx.request('/api/auth/verify', { method: 'POST', body: { challenge_id: value, code: ctx.code() } }), 401);
  });

  test('expired session → 401', async () => {
    const expired = createToken(ctx.env.AUTH_SESSION_SECRET, 'session', { sub: PHONE, iat: now() - 100, seen: now() - 100, exp: now() - 1 });
    await assertJsonError(await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${expired}` }), 401);
  });

  test('payload edited (exp extended) with original signature → 401', async () => {
    const [v, body, sig] = cookie.split('=')[1].split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    payload.exp += 365 * 86400;
    const edited = `${v}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
    await assertJsonError(await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${edited}` }), 401);
  });

  test('garbage, oversized, duplicated and URL-encoded cookies → 401, never 500', async () => {
    for (const value of ['', 'x', 'v1..', '%00', '%E0%A4%A', 'A'.repeat(4000), `${cookie.split('=')[1]}x`, encodeURIComponent('v1.{}.x')]) {
      const response = await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=${value}` });
      assert.equal(response.status, 401, value.slice(0, 20));
    }
    const dup = await ctx.request('/api/auth/me', { cookie: `${SESSION_COOKIE}=garbage; ${cookie}` });
    assert.equal(dup.status, 401, 'first cookie wins');
  });

  test('documented limitation: logout is stateless, a copied cookie stays valid until it expires (≤ 8 h idle / 7 days)', async () => {
    const local = await startApp();
    try {
      const c = await local.signIn();
      assert.equal((await local.request('/api/auth/logout', { method: 'POST', cookie: c })).status, 200);
      assert.equal((await local.request('/api/auth/me', { cookie: c })).status, 200, 'replayed cookie still accepted');
      local.clock.now += 8 * 3600 * 1000;
      assert.equal((await local.request('/api/auth/me', { cookie: c })).status, 401, 'but it dies at the idle limit');
    } finally {
      await local.close();
    }
  });

  test('rotating AUTH_SESSION_SECRET revokes every session', async () => {
    const a = await startApp();
    try {
      const c = await a.signIn();
      const b = await startApp({ env: { ...a.env, AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex') }, clockStart: a.clock.now });
      try {
        await assertJsonError(await b.request('/api/auth/me', { cookie: c }), 401);
      } finally {
        await b.close();
      }
    } finally {
      await a.close();
    }
  });
});

describe('OTP replay and brute force', () => {
  test('a code cannot be replayed on a new challenge', async () => {
    const local = await startApp();
    try {
      local.clock.now += 30_000;
      const code = local.code();
      const first = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: await local.challenge(), code } });
      assert.equal(first.status, 200);
      const replay = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: await local.challenge(), code } });
      await assertJsonError(replay, 401);
      const older = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: await local.challenge(), code: local.code(-1) } });
      await assertJsonError(older, 401);
    } finally {
      await local.close();
    }
  });

  test('concurrent verifies with the same valid code: exactly one succeeds', async () => {
    const local = await startApp();
    try {
      local.clock.now += 30_000;
      const challenges = await Promise.all(Array.from({ length: 8 }, () => local.challenge()));
      const code = local.code();
      const results = await Promise.all(challenges.map(id => local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: id, code } })));
      assert.equal(results.filter(r => r.status === 200).length, 1);
      assert.equal(results.filter(r => r.status === 401).length, 7);
    } finally {
      await local.close();
    }
  });

  test('lockout after 5 wrong codes per challenge, even with the right code next', async () => {
    const local = await startApp();
    try {
      local.clock.now += 30_000;
      const id = await local.challenge();
      const wrong = ['000000', '111111', '222222', '333333', '444444', '555555'].filter(c => ![local.code(-1), local.code(), local.code(1)].includes(c));
      for (let i = 0; i < 5; i += 1) {
        const r = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: id, code: wrong[i] } });
        assert.equal((await assertJsonError(r, 401)).error, 'That code is not valid. Check your authenticator app.');
      }
      const locked = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: id, code: local.code() } });
      assert.equal((await assertJsonError(locked, 401)).error, 'Too many incorrect codes. Please start again.');
      assert.equal(sessionCookieFrom(locked), null);
      const fresh = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: await local.challenge(), code: local.code() } });
      assert.equal(fresh.status, 200, 'a new challenge (requires the password again) works');
    } finally {
      await local.close();
    }
  });

  test('per-IP auth limiter stops code guessing across many challenges (default limit 10)', async () => {
    const local = await startApp({ authAttemptLimit: 10 });
    try {
      let limited = false;
      for (let i = 0; i < 12 && !limited; i += 1) {
        const login = await local.login();
        if (login.status === 429) {
          limited = true;
          break;
        }
        const id = (await login.json()).challenge_id;
        const response = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: id, code: '999999' === local.code() ? '999998' : '999999' } });
        limited = response.status === 429;
      }
      assert.ok(limited, 'blocked within the default auth attempt limit');
    } finally {
      await local.close();
    }
  });

  test('documented: the per-instance attempt map is capped at 1000 challenges (oldest evicted); resetting a locked challenge needs 1000+ failed verifies, which the per-IP auth limiter blocks', async () => {
    const local = await startApp();
    try {
      const nowS = () => Math.floor(local.clock.now / 1000);
      const forge = (jti) => createToken(local.env.AUTH_SESSION_SECRET, 'challenge', { sub: PHONE, jti, exp: nowS() + 300 });
      const target = forge('target');
      const bad = local.code() === '000000' ? '111111' : '000000';
      for (let i = 0; i < 6; i += 1) await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: target, code: bad } });
      const locked = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: target, code: bad } });
      assert.equal((await locked.json()).error, 'Too many incorrect codes. Please start again.');
      for (let batch = 0; batch < 10; batch += 1) {
        await Promise.all(Array.from({ length: 100 }, (_, i) =>
          local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: forge(`filler-${batch}-${i}`), code: bad } }).then(r => r.arrayBuffer())));
      }
      const reset = await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: target, code: bad } });
      assert.equal((await reset.json()).error, 'That code is not valid. Check your authenticator app.', 'counter was evicted');
    } finally {
      await local.close();
    }
  });

  test('expired challenge (5 min) → 401 even with the right code', async () => {
    const local = await startApp();
    try {
      const id = await local.challenge();
      local.clock.now += 5 * 60 * 1000;
      await assertJsonError(await local.request('/api/auth/verify', { method: 'POST', body: { challenge_id: id, code: local.code() } }), 401);
    } finally {
      await local.close();
    }
  });
});

describe('login brute force', () => {
  test('default auth limit: the 11th failed login in 15 min → 429, even with the correct password', async () => {
    const local = await startApp({ authAttemptLimit: 10 });
    try {
      for (let i = 0; i < 10; i += 1) await assertJsonError(await local.login(PHONE, `guess-${i}`), 401);
      await assertJsonError(await local.login(PHONE, PASSWORD), 429);
    } finally {
      await local.close();
    }
  });

  test('wrong phone and wrong password give identical status and body', async () => {
    const a = await ctx.login('+910000000000', PASSWORD);
    const b = await ctx.login(PHONE, 'wrong');
    assert.equal(a.status, b.status);
    assert.deepEqual(await a.json(), await b.json());
  });

  test('timing: median response time for wrong phone vs wrong password within 20%', async () => {
    const samples = { phone: [], password: [] };
    const time = async (key, phone, password) => {
      const t = performance.now();
      const response = await ctx.login(phone, password);
      await response.arrayBuffer();
      samples[key].push(performance.now() - t);
    };
    for (let i = 0; i < 3; i += 1) await time('phone', '+910000000000', 'warmup');
    samples.phone.length = 0;
    for (let i = 0; i < 25; i += 1) {
      if (i % 2) {
        await time('phone', '+910000000000', PASSWORD);
        await time('password', PHONE, `wrong-${i}`);
      } else {
        await time('password', PHONE, `wrong-${i}`);
        await time('phone', '+910000000000', PASSWORD);
      }
    }
    const a = median(samples.phone);
    const b = median(samples.password);
    const diff = Math.abs(a - b) / Math.max(a, b);
    assert.ok(diff < 0.2, `wrong-phone median ${a.toFixed(1)} ms vs wrong-password median ${b.toFixed(1)} ms (diff ${(diff * 100).toFixed(1)}%)`);
    assert.ok(Math.min(a, b) > 5, 'both paths pay for scrypt');
  });
});

describe('rate-limiter bypass via spoofed IP headers', () => {
  async function exhaust(local, headersFor) {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      statuses.push((await local.request('/api/health', { headers: headersFor(i) })).status);
    }
    return statuses;
  }

  test('X-Real-IP / X-Vercel-Forwarded-For rotation gives no fresh quota off Vercel (was exploitable before the fix)', async () => {
    const local = await startApp({ requestLimit: 3 });
    try {
      const statuses = await exhaust(local, i => ({ 'X-Real-IP': `198.51.100.${i}`, 'X-Vercel-Forwarded-For': `203.0.113.${i}` }));
      assert.deepEqual(statuses, [200, 200, 200, 429, 429, 429]);
    } finally {
      await local.close();
    }
  });

  test('production (trust proxy = 1 hop): rotating client-supplied X-Forwarded-For entries before the proxy hop gives no fresh quota', async () => {
    const local = await startApp({ requestLimit: 3, envOverrides: { NODE_ENV: 'production' } });
    try {
      // The proxy appends the real client address as the last entry; attackers control the rest.
      const statuses = await exhaust(local, i => ({ 'X-Forwarded-For': `10.0.0.${i}, 1.2.3.${i}, 203.0.113.50`, 'X-Real-IP': `9.9.9.${i}` }));
      assert.deepEqual(statuses, [200, 200, 200, 429, 429, 429]);
    } finally {
      await local.close();
    }
  });

  test('on Vercel (VERCEL=1) the edge-set x-vercel-forwarded-for is the key', async () => {
    const local = await startApp({ requestLimit: 2, envOverrides: { NODE_ENV: 'production', VERCEL: '1' } });
    try {
      const a = [];
      for (let i = 0; i < 3; i += 1) a.push((await local.request('/api/health', { headers: { 'X-Vercel-Forwarded-For': '203.0.113.7' } })).status);
      assert.deepEqual(a, [200, 200, 429]);
      assert.equal((await local.request('/api/health', { headers: { 'X-Vercel-Forwarded-For': '203.0.113.8' } })).status, 200, 'different real client, own quota');
    } finally {
      await local.close();
    }
  });

  test('documented: production without any proxy in front would trust a single client-sent X-Forwarded-For (deployment must sit behind exactly one proxy, e.g. Vercel)', async () => {
    const local = await startApp({ requestLimit: 1, envOverrides: { NODE_ENV: 'production' } });
    try {
      const statuses = await exhaust(local, i => ({ 'X-Forwarded-For': `198.51.100.${i}` }));
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200]);
    } finally {
      await local.close();
    }
  });

  test('documented: outside production, trust proxy = loopback, so a loopback client (local dev proxy) may set X-Forwarded-For', async () => {
    const local = await startApp({ requestLimit: 1 });
    try {
      const statuses = await exhaust(local, i => ({ 'X-Forwarded-For': `198.51.100.${i}` }));
      assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200]);
    } finally {
      await local.close();
    }
  });
});

describe('security headers', () => {
  const paths = ['/api/health', '/api/auth/me', '/api/properties', '/api/nope', '/'];

  for (const path of paths) {
    test(`${path}: nosniff, no-referrer, no-store, CSP, frame denial, no X-Powered-By`, async () => {
      for (const c of [undefined, cookie]) {
        const response = await ctx.request(path, { cookie: c });
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
        assert.equal(response.headers.get('x-frame-options'), 'DENY');
        assert.equal(response.headers.get('x-powered-by'), null);
        assert.equal(response.headers.get('strict-transport-security'), null, 'HSTS only in production');
      }
    });
  }

  test('HSTS in production', async () => {
    const local = await startApp({ envOverrides: { NODE_ENV: 'production' } });
    try {
      assert.equal((await local.request('/api/health')).headers.get('strict-transport-security'), 'max-age=31536000');
    } finally {
      await local.close();
    }
  });

  test('error responses carry the same headers (403 / 413 / 429)', async () => {
    const forbidden = await ctx.request('/api/properties', { method: 'POST', cookie, body: {}, csrf: false });
    const tooLarge = await ctx.request('/api/properties', { method: 'POST', cookie, rawBody: JSON.stringify({ a: 'x'.repeat(30_000) }) });
    for (const response of [forbidden, tooLarge]) {
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  });
});

describe('secrets never appear in responses or logs', () => {
  test('full workload incl. failures, with request logging enabled', async () => {
    const failures = [
      () => jsonResponse({ ok: false, error: 'Invalid token supplied' }),
      () => new Response('<html>Error</html>'),
      () => new Response('x', { status: 500 }),
      () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })),
      delayed(500)
    ];
    let mode = -1;
    const upstream = (url, init) => (mode < 0 ? jsonResponse({ ok: true, data: [] }) : failures[mode](url, init));
    const bodies = [];
    let env;
    const lines = await captureConsole(async () => {
      const local = await startApp({ envOverrides: { NODE_ENV: 'development' }, upstream, appsScriptTimeoutMs: 50, cacheTtlMs: 0 });
      env = local.env;
      try {
        const record = async (response) => {
          bodies.push(JSON.stringify([...response.headers]), await response.text());
        };
        await record(await local.login(PHONE, 'wrong'));
        await record(await local.login(PHONE, PASSWORD));
        const c = await local.signIn();
        await record(await local.request('/api/auth/me', { cookie: c }));
        for (mode = -1; mode < failures.length; mode += 1) {
          await record(await local.request('/api/properties', { cookie: c }));
          await record(await local.request('/api/pricing?property=x', { cookie: c }));
          await record(await local.request('/api/properties/p', { method: 'DELETE', cookie: c }));
          await record(await local.request('/api/properties', { method: 'POST', cookie: c, body: { property_name: 'a', city: 'b' } }));
        }
        await record(await local.request('/api/properties', { method: 'POST', cookie: c, rawBody: '{bad' }));
        await record(await local.request('/api/properties', { method: 'POST', cookie: c, rawBody: '{}', headers: { 'Content-Type': 'application/json; charset=latin1' } }));
      } finally {
        await local.close();
      }
    });

    assert.ok(lines.some(l => /GET \/api\/properties 200/.test(l)), 'request logging was active');
    assert.ok(lines.some(l => /\[apps-script\]/.test(l)), 'upstream errors were logged');
    const haystack = `${lines.join('\n')}\n${bodies.join('\n')}`;
    const secrets = {
      APPS_SCRIPT_TOKEN: env.APPS_SCRIPT_TOKEN,
      AUTH_SESSION_SECRET: env.AUTH_SESSION_SECRET,
      AUTH_TOTP_SECRET: env.AUTH_TOTP_SECRET,
      AUTH_PASSWORD_HASH: env.AUTH_PASSWORD_HASH,
      password_hash_digest: env.AUTH_PASSWORD_HASH.split('$').at(-1),
      password: PASSWORD
    };
    for (const [name, value] of Object.entries(secrets)) {
      assert.ok(!haystack.includes(value), `${name} leaked`);
    }
    assert.doesNotMatch(haystack, /token=/i, 'no upstream URL with token in logs or responses');
    assert.doesNotMatch(haystack, /\bat \S+ \(.*:\d+:\d+\)/, 'no stack traces');
  });
});
