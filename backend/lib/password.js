/**
 * Password hashing (scrypt) and small comparison helpers.
 */

import crypto from 'crypto';
import { promisify } from 'util';

const scrypt = promisify(crypto.scrypt);

export function constantTimeCompare(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) {
    // Still do a comparison so timing does not reveal the length mismatch early.
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

/**
 * Normalize an Indian or E.164 phone number. 10 digits are assumed to be +91.
 */
export function normalizePhone(phone) {
  const normalized = String(phone ?? '').replace(/[\s\-()]/g, '');
  if (/^\d{10}$/.test(normalized)) return `+91${normalized}`;
  if (/^91\d{10}$/.test(normalized)) return `+${normalized}`;
  return normalized;
}

/**
 * Normalize a sign-in ID for comparison. Something that looks like a phone number is
 * normalized as one (so "99999 00000" and "+919999900000" match); anything else is
 * trimmed and lower-cased (so "Admin" and "admin" match).
 */
export function normalizeLoginId(value) {
  const text = String(value ?? '').trim();
  if (/^\+?[\d\s\-()]{8,}$/.test(text)) return normalizePhone(text);
  return text.toLowerCase();
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const hash = await scrypt(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function isValidPasswordHash(hashString) {
  return typeof hashString === 'string'
    && /^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]+\$[0-9a-f]{128}$/i.test(hashString);
}

// A fixed dummy hash so a missing/invalid configured hash still costs one scrypt call.
const DUMMY_HASH = `scrypt$16384$8$1$${'00'.repeat(16)}$${'00'.repeat(64)}`;

export async function verifyPassword(password, hashString) {
  const target = isValidPasswordHash(hashString) ? hashString : DUMMY_HASH;
  const [, n, r, p, saltHex, storedHex] = target.split('$');
  try {
    const derived = await scrypt(String(password), Buffer.from(saltHex, 'hex'), 64, {
      N: Number(n),
      r: Number(r),
      p: Number(p)
    });
    const matches = constantTimeCompare(derived.toString('hex'), storedHex);
    return matches && target !== DUMMY_HASH;
  } catch {
    return false;
  }
}
