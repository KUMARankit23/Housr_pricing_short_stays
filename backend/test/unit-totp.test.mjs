import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  isValidTotpSecret,
  totpAt,
  currentCounter,
  verifyTotp,
  otpauthUri,
  TOTP_STEP_SECONDS,
  TOTP_DIGITS
} from '../lib/totp.js';

// RFC 6238 Appendix B, SHA1 seed "12345678901234567890". The RFC lists 8-digit
// codes; a 6-digit code is the same value mod 10^6 (the last six digits).
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const RFC_VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130']
];

describe('RFC 6238 test vectors (8 digits truncated to 6)', () => {
  for (const [seconds, eightDigits] of RFC_VECTORS) {
    test(`T=${seconds} → ${eightDigits.slice(-6)}`, () => {
      const counter = Math.floor(seconds / TOTP_STEP_SECONDS);
      assert.equal(totpAt(RFC_SECRET, counter), eightDigits.slice(-6));
      assert.equal(verifyTotp(RFC_SECRET, eightDigits.slice(-6), seconds * 1000), counter);
      assert.equal(verifyTotp(RFC_SECRET, eightDigits, seconds * 1000), null, '8-digit form is not accepted');
    });
  }
});

describe('base32', () => {
  test('RFC 4648 vectors (unpadded)', () => {
    const vectors = [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']];
    for (const [plain, encoded] of vectors) {
      assert.equal(base32Encode(Buffer.from(plain)), encoded);
      assert.equal(base32Decode(encoded).toString(), plain);
    }
  });

  test('decode tolerates lowercase, spaces, dashes and padding', () => {
    assert.equal(base32Decode('mzxw 6ytb-oi======').toString(), 'foobar');
  });

  test('decode rejects characters outside the alphabet', () => {
    for (const bad of ['MZXW1', 'MZXW8', 'MZ!W', 'MZXW6\u0000']) {
      assert.throws(() => base32Decode(bad), /Invalid base32/);
    }
  });

  test('random round trip', () => {
    for (let i = 0; i < 50; i += 1) {
      const bytes = Buffer.from(Array.from({ length: i }, (_, j) => (j * 37 + i) & 255));
      assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
    }
  });
});

describe('secrets', () => {
  test('generateTotpSecret: 160-bit, valid, unique', () => {
    const a = generateTotpSecret();
    assert.match(a, /^[A-Z2-7]{32}$/);
    assert.equal(base32Decode(a).length, 20);
    assert.equal(isValidTotpSecret(a), true);
    assert.notEqual(generateTotpSecret(), a);
  });

  test('isValidTotpSecret rejects short, invalid and non-string secrets', () => {
    for (const bad of ['', 'AAAA', 'MZXW6YTBOI', '0000000000000000', 'ABCDEFGH!JKLMNOP', null, undefined, 123, {}]) {
      assert.equal(isValidTotpSecret(bad), false, String(bad));
    }
    assert.equal(isValidTotpSecret('JBSW Y3DP EHPK 3PXP'), true, '80-bit secret with spaces');
  });
});

describe('verifyTotp', () => {
  const secret = generateTotpSecret();
  const nowMs = Date.UTC(2026, 5, 1, 10, 0, 15);
  const counter = currentCounter(nowMs);

  test('accepts current step and ±1 step (clock drift), returns the matching counter', () => {
    assert.equal(verifyTotp(secret, totpAt(secret, counter), nowMs), counter);
    assert.equal(verifyTotp(secret, totpAt(secret, counter - 1), nowMs), counter - 1);
    assert.equal(verifyTotp(secret, totpAt(secret, counter + 1), nowMs), counter + 1);
  });

  test('rejects ±2 steps and honours a custom window', () => {
    for (const offset of [-2, 2, -10, 10]) {
      const code = totpAt(secret, counter + offset);
      // Skip the rare case where an out-of-window code collides with an in-window one.
      if ([-1, 0, 1].some(o => totpAt(secret, counter + o) === code)) continue;
      assert.equal(verifyTotp(secret, code, nowMs), null, `offset ${offset}`);
    }
    const prev = totpAt(secret, counter - 1);
    if (prev !== totpAt(secret, counter)) assert.equal(verifyTotp(secret, prev, nowMs, 0), null);
  });

  test('step boundaries: last ms of a step vs first ms of the next', () => {
    const boundary = (counter + 1) * TOTP_STEP_SECONDS * 1000;
    assert.equal(currentCounter(boundary - 1), counter);
    assert.equal(currentCounter(boundary), counter + 1);
  });

  test('invalid input is rejected without throwing', () => {
    const good = totpAt(secret, counter);
    for (const bad of [
      '', '12345', '1234567', 'abcdef', ` ${good}`, `${good} `, `${good}\n`, '12 456', '-12345', '+12345',
      '１２３４５６', '1e5000', '0x1234', null, undefined, Number(good), [good], { code: good }
    ]) {
      assert.equal(verifyTotp(secret, bad, nowMs), null, JSON.stringify(bad));
    }
  });

  test('codes are always 6 zero-padded digits', () => {
    assert.equal(TOTP_DIGITS, 6);
    for (let c = 0; c < 200; c += 1) assert.match(totpAt(secret, c), /^\d{6}$/);
  });

  test('a clock at the epoch does not throw on negative counters', () => {
    assert.equal(verifyTotp(secret, totpAt(secret, 0), 0), 0);
    assert.equal(verifyTotp(secret, '000000', 0) === null || verifyTotp(secret, '000000', 0) >= 0, true);
  });
});

test('otpauthUri encodes label and parameters', () => {
  const uri = otpauthUri({ secret: 'JBSWY3DPEHPK3PXP', account: '+91 99999 00000', issuer: 'Housr & Co' });
  assert.match(uri, /^otpauth:\/\/totp\/Housr%20%26%20Co%3A%2B91%2099999%2000000\?/);
  const params = new URL(uri.replace('otpauth://', 'https://x/')).searchParams;
  assert.equal(params.get('secret'), 'JBSWY3DPEHPK3PXP');
  assert.equal(params.get('issuer'), 'Housr & Co');
  assert.equal(params.get('digits'), '6');
  assert.equal(params.get('period'), '30');
  assert.equal(params.get('algorithm'), 'SHA1');
});
