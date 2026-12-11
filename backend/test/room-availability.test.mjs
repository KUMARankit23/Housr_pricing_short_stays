/** Room availability route: sign-in required, rows passed through as text, upstream errors not leaked. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, assertJsonError, jsonResponse } from './helpers.mjs';

const OLD = { ok: true, data: [['Property', 'City', '12-11'], ['Housr Wakad', 'Pune', 5], ['Bad row'], 'not a row', [null, 'x', '']] };
let reply = { ok: true, data: { available: [['Property', 'City', '12-11'], ['Housr Wakad', 'Pune', 5], 'not a row'], sold: [['Property', 'City', '11.Dec'], ['Housr Wakad', 'Pune', 45]], price: [['Property', 'City', '11/12/2026'], ['Housr Wakad', 'Pune', '1,753']] } };
const upstream = (url) => {
  const action = new URL(url).searchParams.get('action');
  if (action === 'roomAvailability') return jsonResponse(reply);
  return jsonResponse({ ok: true, data: [] });
};

let ctx; let cookie;
before(async () => { ctx = await startApp({ cacheTtlMs: 0, upstream }); cookie = await ctx.signIn(); });
after(() => ctx.close());
beforeEach(() => { ctx.calls.length = 0; });

describe('GET /api/room-availability', () => {
  test('needs a session (401); upstream never called', async () => {
    await assertJsonError(await ctx.request('/api/room-availability'), 401);
    assert.equal(ctx.calls.length, 0);
  });
  test('returns available, sold and price rows as text cells; non-rows dropped', async () => {
    const r = await ctx.request('/api/room-availability', { cookie });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), {
      available: [['Property', 'City', '12-11'], ['Housr Wakad', 'Pune', '5']],
      sold: [['Property', 'City', '11.Dec'], ['Housr Wakad', 'Pune', '45']],
      price: [['Property', 'City', '11/12/2026'], ['Housr Wakad', 'Pune', '1,753']]
    });
    assert.equal(new URL(ctx.calls[0].url).searchParams.get('action'), 'roomAvailability');
  });
  test('an older Apps Script (availability rows only) still works, sold empty', async () => {
    const keep = reply; reply = OLD;
    const r = await ctx.request('/api/room-availability', { cookie });
    assert.deepEqual(await r.json(), { available: [['Property', 'City', '12-11'], ['Housr Wakad', 'Pune', '5'], ['Bad row'], ['', 'x', '']], sold: [], price: [] });
    reply = keep;
  });
  test('not set up upstream → an error status, the upstream message is not passed on', async () => {
    reply = { ok: false, error: 'Room availability is not set up (SS_BOOKINGS_SHEET_ID)' };
    const r = await ctx.request('/api/room-availability', { cookie });
    assert.ok(r.status >= 500, String(r.status));
    assert.ok(!(await r.text()).includes('SS_BOOKINGS_SHEET_ID'));
  });
});
