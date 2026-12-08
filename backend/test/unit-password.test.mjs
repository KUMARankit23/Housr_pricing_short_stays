import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  constantTimeCompare,
  normalizePhone,
  hashPassword,
  verifyPassword,
  isValidPasswordHash
} from '../lib/password.js';
import { median } from './helpers.mjs';

const PASSWORD = 'correct horse battery staple';
const hash = await hashPassword(PASSWORD);

describe('hashPassword / isValidPasswordHash', () => {
  test('produces a scrypt$N$r$p$salt$hash string that validates', () => {
    assert.match(hash, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(isValidPasswordHash(hash), true);
  });

  test('salts are random: same password gives different hashes', async () => {
    assert.notEqual(await hashPassword(PASSWORD), hash);
  });

  test('rejects malformed hashes and non-strings', () => {
    for (const bad of [
      '', 'scrypt', 'bcrypt$2b$10$abc', hash.replace('scrypt', 'SCRYPTX'),
      hash.slice(0, -2), `${hash}00`, hash.replace(/\$[0-9a-f]{32}\$/, '$zz$'),
      `${hash}\n`, null, undefined, 42, {}, []
    ]) {
      assert.equal(isValidPasswordHash(bad), false, String(bad).slice(0, 40));
    }
  });
});

describe('verifyPassword', () => {
  test('accepts the right password', async () => {
    assert.equal(await verifyPassword(PASSWORD, hash), true);
  });

  test('rejects wrong, empty, case-changed and padded passwords', async () => {
    for (const wrong of ['', 'nope', PASSWORD.toUpperCase(), `${PASSWORD} `, ` ${PASSWORD}`, PASSWORD.slice(0, -1)]) {
      assert.equal(await verifyPassword(wrong, hash), false, JSON.stringify(wrong));
    }
  });

  test('non-string input is coerced and rejected, never throws', async () => {
    for (const value of [null, undefined, 0, {}, [], { toString: () => 'x' }]) {
      assert.equal(await verifyPassword(value, hash), false);
    }
  });

  test('malformed or missing configured hash → false (dummy-hash path)', async () => {
    for (const bad of ['', 'garbage', undefined, null, 'scrypt$1$1$1$00$00']) {
      assert.equal(await verifyPassword(PASSWORD, bad), false);
    }
  });

  test('the dummy hash itself never verifies, even for the password that would derive it', async () => {
    const dummy = `scrypt$16384$8$1$${'00'.repeat(16)}$${'00'.repeat(64)}`;
    assert.equal(isValidPasswordHash(dummy), true);
    assert.equal(await verifyPassword('', dummy), false);
  });

  test('impossible scrypt parameters (memory limit) are caught → false', async () => {
    const huge = hash.replace('scrypt$16384$', 'scrypt$1048576$');
    assert.equal(isValidPasswordHash(huge), true);
    assert.equal(await verifyPassword(PASSWORD, huge), false);
    const notPowerOfTwo = hash.replace('scrypt$16384$', 'scrypt$1000$');
    assert.equal(await verifyPassword(PASSWORD, notPowerOfTwo), false);
  });

  test('dummy-hash path costs about as much as a real check (no fast-fail timing leak)', async () => {
    const real = [];
    const dummy = [];
    for (let i = 0; i < 7; i += 1) {
      let t = performance.now();
      await verifyPassword('wrong', hash);
      real.push(performance.now() - t);
      t = performance.now();
      await verifyPassword('wrong', 'not-a-hash');
      dummy.push(performance.now() - t);
    }
    const ratio = median(dummy) / median(real);
    assert.ok(ratio > 0.5 && ratio < 2, `dummy/real scrypt time ratio ${ratio.toFixed(2)}`);
  });
});

describe('constantTimeCompare', () => {
  test('equal, unequal, different lengths and non-strings', () => {
    assert.equal(constantTimeCompare('abc', 'abc'), true);
    assert.equal(constantTimeCompare('abc', 'abd'), false);
    assert.equal(constantTimeCompare('abc', 'abcd'), false);
    assert.equal(constantTimeCompare('', ''), true);
    assert.equal(constantTimeCompare(undefined, 'undefined'), true, 'coerces with String()');
    assert.equal(constantTimeCompare(123, '123'), true);
    assert.equal(constantTimeCompare('é', 'e'), false);
  });
});

describe('normalizePhone', () => {
  const cases = [
    ['9999900000', '+919999900000'],
    ['919999900000', '+919999900000'],
    ['+919999900000', '+919999900000'],
    ['+91 99999-00000', '+919999900000'],
    ['(999) 990-0000', '+919999900000'],
    ['  9999900000  ', '+919999900000'],
    ['+14155550100', '+14155550100'],
    ['99999', '99999'],
    ['', ''],
    [null, ''],
    [undefined, ''],
    [9999900000, '+919999900000'],
    ["9999900000' OR '1'='1", "9999900000'OR'1'='1"]
  ];
  for (const [input, expected] of cases) {
    test(`${JSON.stringify(input)} → ${JSON.stringify(expected)}`, () => {
      assert.equal(normalizePhone(input), expected);
    });
  }
});
