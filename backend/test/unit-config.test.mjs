import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, clientIp } from '../app.js';
import { makeEnv } from './helpers.mjs';

const ALL = ['APPS_SCRIPT_URL', 'APPS_SCRIPT_TOKEN', 'AUTH_USER_ID', 'AUTH_PASSWORD_HASH', 'AUTH_SESSION_SECRET'];
const base = await makeEnv();

describe('loadConfig', () => {
  test('a complete environment has no problems', () => {
    const config = loadConfig(base);
    assert.deepEqual(config.problems, []);
    assert.equal(config.nodeEnv, 'test');
    assert.equal(config.isProduction, false);
    assert.equal(config.trustVercelHeaders, false);
  });

  test('an empty environment lists every variable, by name only', () => {
    const config = loadConfig({});
    assert.deepEqual(config.problems, ALL);
    assert.equal(config.nodeEnv, 'development');
    assert.deepEqual(config.frontendOrigins, ['http://localhost:5177'], 'dev default origin');
  });

  test('defaults to process.env when called without arguments', () => {
    assert.ok(Array.isArray(loadConfig().problems));
  });

  const bad = {
    APPS_SCRIPT_URL: ['http://script.google.com/x', 'https://evil.com/script.google.com/', 'https://script.google.com.evil.com/x', 'javascript:alert(1)'],
    APPS_SCRIPT_TOKEN: ['short', '               '],
    AUTH_USER_ID: ['', '   ', 'x'.repeat(101)],
    AUTH_PASSWORD_HASH: ['plain-password', 'scrypt$1$1$1$00$00'],
    AUTH_SESSION_SECRET: ['abc', 'z'.repeat(64), 'a'.repeat(63)]
  };
  for (const [name, values] of Object.entries(bad)) {
    for (const value of values) {
      test(`${name}=${JSON.stringify(value).slice(0, 40)} is reported`, () => {
        const config = loadConfig({ ...base, [name]: value });
        assert.deepEqual(config.problems, [name]);
      });
    }
  }

  test('values are trimmed / normalised', () => {
    const config = loadConfig({
      ...base,
      APPS_SCRIPT_URL: `  ${base.APPS_SCRIPT_URL}  `,
      APPS_SCRIPT_TOKEN: `  ${base.APPS_SCRIPT_TOKEN}\n`,
      AUTH_USER_ID: '  Housr-Admin ',
      AUTH_SESSION_SECRET: ` ${base.AUTH_SESSION_SECRET} `,
      FRONTEND_ORIGINS: ' https://a.example.com/ ,https://b.example.com//,, '
    });
    assert.deepEqual(config.problems, []);
    assert.equal(config.authUserId, 'housr-admin');
    assert.deepEqual(config.frontendOrigins, ['https://a.example.com', 'https://b.example.com']);
  });

  test('older setups: AUTH_PHONE is used as the ID when AUTH_USER_ID is not set; AUTH_USER_ID wins', () => {
    const { AUTH_USER_ID, ...rest } = base;
    const legacy = loadConfig({ ...rest, AUTH_PHONE: '99999 00000' });
    assert.deepEqual(legacy.problems, []);
    assert.equal(legacy.authUserId, '+919999900000');
    assert.equal(loadConfig({ ...base, AUTH_PHONE: '9999900000' }).authUserId, AUTH_USER_ID);
  });

  test('an old AUTH_TOTP_SECRET left in the environment is ignored', () => {
    assert.deepEqual(loadConfig({ ...base, AUTH_TOTP_SECRET: 'anything' }).problems, []);
  });

  test('production: no default origin; VERCEL=1 enables Vercel IP headers', () => {
    const config = loadConfig({ ...base, NODE_ENV: 'production', FRONTEND_ORIGINS: '', VERCEL: '1' });
    assert.equal(config.isProduction, true);
    assert.deepEqual(config.frontendOrigins, []);
    assert.equal(config.trustVercelHeaders, true);
  });

  test('the problems list never contains values', () => {
    const config = loadConfig({ ...base, APPS_SCRIPT_TOKEN: 'leak', AUTH_SESSION_SECRET: 'leak2' });
    assert.ok(!JSON.stringify(config.problems).includes('leak'));
  });
});

describe('clientIp (rate-limit key)', () => {
  const req = (ip, headers = {}) => ({ ip, headers });

  test('uses req.ip and ignores client-supplied X-Real-IP / X-Vercel-Forwarded-For off Vercel', () => {
    assert.equal(clientIp(req('203.0.113.5', { 'x-real-ip': '1.1.1.1', 'x-vercel-forwarded-for': '2.2.2.2' })), '203.0.113.5');
  });

  test('on Vercel uses the first x-vercel-forwarded-for / x-real-ip entry', () => {
    assert.equal(clientIp(req('10.0.0.1', { 'x-vercel-forwarded-for': '198.51.100.7, 10.0.0.1' }), true), '198.51.100.7');
    assert.equal(clientIp(req('10.0.0.1', { 'x-real-ip': '198.51.100.8' }), true), '198.51.100.8');
    assert.equal(clientIp(req('10.0.0.1', { 'x-real-ip': ['198.51.100.9', 'x'] }), true), '198.51.100.9');
    assert.equal(clientIp(req('10.0.0.1', {}), true), '10.0.0.1');
  });

  test('IPv6 addresses are grouped by /56 so one host cannot rotate addresses', () => {
    const a = clientIp(req('2001:db8:abcd:1200::1'));
    const b = clientIp(req('2001:db8:abcd:12ff::9999'));
    assert.equal(a, b);
  });

  test('missing ip → "unknown"', () => {
    assert.equal(clientIp(req(undefined)), 'unknown');
  });
});
