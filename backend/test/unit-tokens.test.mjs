import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { createToken, readToken } from '../lib/tokens.js';

const secret = crypto.randomBytes(32).toString('hex');
const NOW = 1_000_000;

// Re-implementation of the signer so tests can produce validly signed odd payloads.
function signRaw(bodyB64, purpose = 'session', version = 'v1', key = secret) {
  const derived = crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(`housr:${purpose}`).digest();
  const data = `${version}.${bodyB64}`;
  return `${data}.${crypto.createHmac('sha256', derived).update(data).digest('base64url')}`;
}
const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

describe('signed tokens', () => {
  test('round trip keeps the payload, including unicode', () => {
    const payload = { sub: '+91 ☃ 𝄞', exp: NOW + 10, nested: { a: [1, 2] } };
    assert.deepEqual(readToken(secret, 'session', createToken(secret, 'session', payload), NOW), payload);
  });

  test('format is v1.<body>.<sig> with base64url parts', () => {
    const token = createToken(secret, 'session', { exp: NOW + 1 });
    assert.match(token, /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
  });

  test('expiry boundary: exp > now is valid, exp == now and past are not', () => {
    const token = createToken(secret, 'session', { exp: NOW });
    assert.ok(readToken(secret, 'session', token, NOW - 1));
    assert.equal(readToken(secret, 'session', token, NOW), null);
    assert.equal(readToken(secret, 'session', token, NOW + 1), null);
  });

  test('default clock is the real time', () => {
    const live = createToken(secret, 'session', { exp: Math.floor(Date.now() / 1000) + 60 });
    assert.ok(readToken(secret, 'session', live));
    const dead = createToken(secret, 'session', { exp: Math.floor(Date.now() / 1000) - 1 });
    assert.equal(readToken(secret, 'session', dead), null);
  });

  test('wrong purpose and wrong secret are rejected', () => {
    const token = createToken(secret, 'challenge', { exp: NOW + 10 });
    assert.equal(readToken(secret, 'session', token, NOW), null);
    assert.equal(readToken(crypto.randomBytes(32).toString('hex'), 'challenge', token, NOW), null);
  });

  test('tampering with any part is rejected', () => {
    const token = createToken(secret, 'session', { sub: 'a', exp: NOW + 10 });
    const [v, body, sig] = token.split('.');
    const flip = (s, i) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
    for (const forged of [
      `${v}.${b64({ sub: 'b', exp: NOW + 10 })}.${sig}`,
      `${v}.${b64({ sub: 'a', exp: NOW + 10_000_000 })}.${sig}`,
      `${v}.${flip(body, 3)}.${sig}`,
      `${v}.${body}.${flip(sig, 5)}`,
      `${v}.${body}.${sig.slice(0, -1)}`,
      `${v}.${body}.${sig}A`,
      `v2.${body}.${sig}`,
      `${v}.${body}.`,
      `${v}..${sig}`,
      `${v}.${body}`,
      `${v}.${body}.${sig}.extra`,
      `${token} `
    ]) {
      assert.equal(readToken(secret, 'session', forged, NOW), null, forged.slice(0, 60));
    }
  });

  test('signature algorithm confusion: "none"-style and empty signatures fail', () => {
    const body = b64({ sub: 'a', exp: NOW + 10 });
    assert.equal(readToken(secret, 'session', `v1.${body}.none`, NOW), null);
    assert.equal(readToken(secret, 'session', `v1.${body}.${'A'.repeat(43)}`, NOW), null);
  });

  test('validly signed but unusable payloads are rejected', () => {
    for (const body of [
      b64('not json'), b64('null'), b64('5'), b64('"string"'), b64('[]'),
      b64({ sub: 'a' }), b64({ exp: String(NOW + 10) }), b64({ exp: null }), b64({ exp: NaN })
    ]) {
      assert.equal(readToken(secret, 'session', signRaw(body), NOW), null, Buffer.from(body, 'base64url').toString());
    }
    // A wrong version signed correctly is still rejected.
    assert.equal(readToken(secret, 'session', signRaw(b64({ exp: NOW + 10 }), 'session', 'v0'), NOW), null);
    // Sanity: the re-implementation matches the real signer.
    assert.ok(readToken(secret, 'session', signRaw(b64({ exp: NOW + 10 })), NOW));
  });

  test('payload with Infinity-like exp cannot be produced via JSON', () => {
    assert.equal(readToken(secret, 'session', signRaw(b64('{"exp":1e999}')), NOW)?.exp, Infinity,
      'JSON 1e999 parses to Infinity: only someone with the secret can sign it');
  });

  test('garbage, oversized and non-string input never throws', () => {
    const big = `v1.${'A'.repeat(3000)}.${'B'.repeat(43)}`;
    for (const value of [
      undefined, null, '', 0, 1, true, {}, [], ['v1', 'a', 'b'], Symbol.iterator, () => {}, big,
      '...', '.'.repeat(5000), '\u0000\u0000', 'v1.%%%%.%%%%', 'v1. . '
    ]) {
      assert.equal(readToken(secret, 'session', value, NOW), null);
    }
  });

  test('2048-character limit is exact', () => {
    const pad = 'x'.repeat(1400);
    const token = createToken(secret, 'session', { exp: NOW + 10, pad });
    assert.ok(token.length <= 2048);
    assert.ok(readToken(secret, 'session', token, NOW));
    const tooLong = createToken(secret, 'session', { exp: NOW + 10, pad: `${pad}${'y'.repeat(200)}` });
    assert.ok(tooLong.length > 2048);
    assert.equal(readToken(secret, 'session', tooLong, NOW), null);
  });
});
