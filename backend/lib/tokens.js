/**
 * Stateless signed tokens (HMAC-SHA256).
 *
 * Vercel functions have no shared disk, so sessions and login challenges are
 * carried by the client as tamper-proof tokens instead of database rows.
 * Rotating AUTH_SESSION_SECRET signs everyone out.
 */

import crypto from 'crypto';

const TOKEN_VERSION = 'v1';

function deriveKey(secret, purpose) {
  return crypto.createHmac('sha256', Buffer.from(secret, 'hex')).update(`housr:${purpose}`).digest();
}

function sign(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest('base64url');
}

export function createToken(secret, purpose, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const data = `${TOKEN_VERSION}.${body}`;
  return `${data}.${sign(deriveKey(secret, purpose), data)}`;
}

/**
 * Returns the payload when the signature is valid and `exp` is in the future,
 * otherwise null. Never throws on malformed input.
 */
export function readToken(secret, purpose, token, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null;

  const data = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(sign(deriveKey(secret, purpose), data));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || typeof payload.exp !== 'number') return null;
  if (payload.exp <= nowSeconds) return null;
  return payload;
}
