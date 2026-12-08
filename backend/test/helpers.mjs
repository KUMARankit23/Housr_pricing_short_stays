/**
 * Shared test helpers. Not a test file itself (no `.test.` in the name).
 * Every app instance here uses a stubbed fetch: the real Apps Script URL is never called.
 */

import assert from 'node:assert/strict';
import crypto from 'crypto';
import http from 'http';
import { createApp, loadConfig, SESSION_COOKIE, CSRF_HEADER, CSRF_HEADER_VALUE } from '../app.js';
import { hashPassword } from '../lib/password.js';
import { generateTotpSecret, totpAt, currentCounter } from '../lib/totp.js';

export { SESSION_COOKIE, CSRF_HEADER, CSRF_HEADER_VALUE };

export const PHONE = '+919999900000';
export const PASSWORD = 'correct horse battery staple';
export const ORIGIN = 'https://dashboard.example.com';
export const EVIL_ORIGIN = 'https://evil.example.com';
export const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/test/exec';
export const START = Date.UTC(2026, 0, 1, 12, 0, 0);

let hashPromise;
export function passwordHash() {
  hashPromise ??= hashPassword(PASSWORD);
  return hashPromise;
}

export async function makeEnv(overrides = {}) {
  return {
    NODE_ENV: 'test',
    APPS_SCRIPT_URL,
    APPS_SCRIPT_TOKEN: `tok${crypto.randomBytes(16).toString('hex')}`,
    AUTH_PHONE: PHONE,
    AUTH_PASSWORD_HASH: await passwordHash(),
    AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    AUTH_TOTP_SECRET: generateTotpSecret(),
    FRONTEND_ORIGINS: ORIGIN,
    ...overrides
  };
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Default fake Apps Script: echoes the action for writes, returns one row for reads. */
export function defaultUpstream(url, init = {}) {
  if (init.method === 'POST') {
    const sent = JSON.parse(init.body);
    return jsonResponse({ ok: true, data: { echoed: sent.action }, message: `${sent.action} done` });
  }
  const action = new URL(url).searchParams.get('action');
  if (action === 'trends') return jsonResponse({ ok: true, data: { points: [1, 2, 3] } });
  return jsonResponse({ ok: true, data: [{ property: 'Test', site: 'housr', action }] });
}

/** A fetch stub that waits `ms` (honouring the abort signal) before answering. */
export function delayed(ms, respond = defaultUpstream) {
  return (url, init = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        resolve(respond(url, init));
      } catch (err) {
        reject(err);
      }
    }, ms);
    init.signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(init.signal.reason);
    }, { once: true });
  });
}

export function sessionCookieFrom(response) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return header ? header.split(';')[0] : null;
}

export function request(base, path, { method = 'GET', body, rawBody, cookie, headers = {}, csrf = true } = {}) {
  const finalHeaders = { ...headers };
  const hasType = Object.keys(finalHeaders).some(key => key.toLowerCase() === 'content-type');
  if ((body !== undefined || rawBody !== undefined) && !hasType) finalHeaders['Content-Type'] = 'application/json';
  if (cookie) finalHeaders.Cookie = cookie;
  if (csrf && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !(CSRF_HEADER in finalHeaders)) {
    finalHeaders[CSRF_HEADER] = CSRF_HEADER_VALUE;
  }
  return fetch(`${base}${path}`, {
    method,
    headers: finalHeaders,
    body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    redirect: 'manual'
  });
}

/** Raw HTTP request (no URL normalisation), for path traversal and odd headers. */
export function rawRequest(base, { method = 'GET', path, headers = {}, body } = {}) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, method, path, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

export async function listen(app) {
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

export async function closeServer(server) {
  server.closeAllConnections?.();
  await new Promise(resolve => server.close(resolve));
}

/**
 * Start an app on a random port with a stubbed Apps Script and a controllable clock.
 * Options other than env/envOverrides/upstream/clockStart go to createApp.
 */
export async function startApp({ env, envOverrides, upstream = defaultUpstream, clockStart = START, ...options } = {}) {
  const finalEnv = env ?? await makeEnv(envOverrides);
  const config = loadConfig(finalEnv);
  const clock = { now: clockStart };
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return upstream(url, init, calls.length);
  };
  const app = createApp(config, {
    fetchImpl,
    now: () => clock.now,
    requestLimit: 100_000,
    authAttemptLimit: 100_000,
    ...options
  });
  const { server, url } = await listen(app);

  const ctx = {
    env: finalEnv,
    config,
    clock,
    calls,
    server,
    url,
    app,
    request: (path, opts) => request(url, path, opts),
    raw: (opts) => rawRequest(url, opts),
    code: (offset = 0) => totpAt(finalEnv.AUTH_TOTP_SECRET, currentCounter(clock.now) + offset),
    async login(phone = PHONE, password = PASSWORD) {
      const response = await ctx.request('/api/auth/login', { method: 'POST', body: { phone, password } });
      return response;
    },
    async challenge() {
      const response = await ctx.login();
      assert.equal(response.status, 200);
      return (await response.json()).challenge_id;
    },
    async signIn() {
      // Each sign-in needs a fresh TOTP step (codes cannot be replayed).
      clock.now += 30_000;
      const challengeId = await ctx.challenge();
      const verify = await ctx.request('/api/auth/verify', { method: 'POST', body: { challenge_id: challengeId, code: ctx.code() } });
      assert.equal(verify.status, 200, 'verify succeeds');
      const cookie = sessionCookieFrom(verify);
      assert.ok(cookie, 'session cookie is set');
      return cookie;
    },
    close: () => closeServer(server)
  };
  return ctx;
}

/** Capture everything written through console.* while `fn` runs. */
export async function captureConsole(fn) {
  const lines = [];
  const methods = ['log', 'error', 'warn', 'info', 'debug'];
  const originals = Object.fromEntries(methods.map(name => [name, console[name]]));
  for (const name of methods) {
    console[name] = (...args) => lines.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg) ?? String(arg))).join(' '));
  }
  try {
    await fn(lines);
  } finally {
    Object.assign(console, originals);
  }
  return lines;
}

export async function assertJsonError(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type') || '', /^application\/json/);
  const body = await response.json();
  assert.equal(typeof body.error, 'string', 'error body has a string "error"');
  assert.ok(body.error.length > 0);
  return body;
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
