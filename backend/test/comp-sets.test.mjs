/** Comp set routes: auth, CSRF, validation, upstream mapping. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, assertJsonError, jsonResponse } from './helpers.mjs';

const upstream = (url, init = {}) => {
  if (init.method === 'POST') {
    const sent = JSON.parse(init.body);
    if (sent.comp_id === 'missing') return jsonResponse({ ok: false, error: 'competitor not found' });
    return jsonResponse({ ok: true, data: { echoed: sent.action } });
  }
  const action = new URL(url).searchParams.get('action');
  if (action === 'compSets') return jsonResponse({ ok: true, data: { competitors: [{ comp_id: 'GGN-5-a' }], rules: [{ housr_property: 'X' }] } });
  if (action === 'compPricing') return jsonResponse({ ok: true, data: [{ comp_id: 'GGN-5-a', final: 1904 }] });
  return jsonResponse({ ok: true, data: [] });
};

let ctx; let cookie;
before(async () => { ctx = await startApp({ cacheTtlMs: 0, upstream }); cookie = await ctx.signIn(); });
after(() => ctx.close());
beforeEach(() => { ctx.calls.length = 0; });

const MMT = 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1';

describe('comp sets: sign-in and CSRF', () => {
  const routes = [
    ['GET', '/api/comp-sets'], ['GET', '/api/comp-pricing'],
    ['POST', '/api/comp-sets/competitors'], ['PUT', '/api/comp-sets/competitors/a'],
    ['DELETE', '/api/comp-sets/competitors/a'], ['PUT', '/api/comp-sets/rules']
  ];
  test('every comp set route needs a session (401), upstream never called', async () => {
    for (const [method, path] of routes) await assertJsonError(await ctx.request(path, { method, body: method === 'GET' ? undefined : {} }), 401);
    assert.equal(ctx.calls.length, 0);
  });
  test('writes without the CSRF header are refused (403)', async () => {
    for (const [method, path] of routes.filter(r => r[0] !== 'GET')) {
      await assertJsonError(await ctx.request(path, { method, cookie, body: { competitor: 'x' }, csrf: false }), 403);
    }
    assert.equal(ctx.calls.length, 0);
  });
});

describe('comp sets: reads', () => {
  test('GET /api/comp-sets → {competitors, rules}', async () => {
    const r = await ctx.request('/api/comp-sets', { cookie });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { competitors: [{ comp_id: 'GGN-5-a' }], rules: [{ housr_property: 'X' }] });
  });
  test('GET /api/comp-pricing maps query names', async () => {
    const r = await ctx.request('/api/comp-pricing?compSetId=GGN-5&site=goibibo&fromDate=2026-12-01&toDate=2026-12-10&limit=500&x=1', { cookie });
    assert.equal(r.status, 200);
    assert.equal((await r.json())[0].final, 1904);
    const sent = new URL(ctx.calls[0].url).searchParams;
    assert.equal(sent.get('action'), 'compPricing'); assert.equal(sent.get('comp_set_id'), 'GGN-5');
    assert.equal(sent.get('from_date'), '2026-12-01'); assert.equal(sent.get('limit'), '500'); assert.equal(sent.has('x'), false);
  });
  test('bad comp-pricing filters → 400', async () => {
    for (const q of ['site=housr', 'compSetId=../x', 'fromDate=2026-13-01', 'limit=0', 'limit=10001']) {
      await assertJsonError(await ctx.request('/api/comp-pricing?' + q, { cookie }), 400);
    }
    assert.equal(ctx.calls.length, 0);
  });
});

describe('comp sets: writes', () => {
  test('add competitor → 201, only known fields forwarded', async () => {
    const r = await ctx.request('/api/comp-sets/competitors', { method: 'POST', cookie, body: { comp_set_id: 'ggn-5', competitor: 'Windchime 853', role: 'Core', makemytrip_url: MMT, evil: 1 } });
    assert.equal(r.status, 201);
    const sent = JSON.parse(ctx.calls[0].init.body);
    assert.equal(sent.action, 'addCompetitor'); assert.equal(sent.comp_set_id, 'GGN-5'); assert.equal('evil' in sent, false);
  });
  test('add competitor: bad input → 400', async () => {
    const bad = [
      {}, { comp_set_id: 'GGN-5' }, { comp_set_id: 'GGN 5!', competitor: 'x' },
      { comp_set_id: 'GGN-5', competitor: 'x', role: 'Boss' },
      { comp_set_id: 'GGN-5', competitor: 'x', makemytrip_url: 'https://www.makemytrip.global/x' },
      { comp_set_id: 'GGN-5', competitor: 'x', makemytrip_url: 'http://www.makemytrip.com/x' },
      { comp_set_id: 'GGN-5', competitor: 'x', goibibo_url: 'https://goibibo.com.evil.io/x' },
      { comp_set_id: 'GGN-5', competitor: 'x', goibibo_url: 'javascript:alert(1)' }
    ];
    for (const body of bad) await assertJsonError(await ctx.request('/api/comp-sets/competitors', { method: 'POST', cookie, body }), 400);
    assert.equal(ctx.calls.length, 0);
  });
  test('update competitor → 200; unknown fields / empty → 400; upstream refusal → 400 with message', async () => {
    const ok = await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'PUT', cookie, body: { goibibo_url: 'https://www.goibibo.com/hotels/x/', is_active: false } });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ctx.calls[0].init.body).updates, { goibibo_url: 'https://www.goibibo.com/hotels/x/', is_active: false });
    await assertJsonError(await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'PUT', cookie, body: { comp_set_id: 'X' } }), 400);
    await assertJsonError(await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'PUT', cookie, body: {} }), 400);
    await assertJsonError(await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'PUT', cookie, body: { is_active: 'no' } }), 400);
    await assertJsonError(await ctx.request('/api/comp-sets/competitors/bad%20id', { method: 'PUT', cookie, body: { notes: 'x' } }), 400);
    const missing = await ctx.request('/api/comp-sets/competitors/missing', { method: 'PUT', cookie, body: { notes: 'x' } });
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error, /not found/);
  });
  test('remove competitor needs the name', async () => {
    await assertJsonError(await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'DELETE', cookie, body: {} }), 400);
    const r = await ctx.request('/api/comp-sets/competitors/GGN-5-a', { method: 'DELETE', cookie, body: { competitor: 'A' } });
    assert.equal(r.status, 200);
    const sent = JSON.parse(ctx.calls[0].init.body);
    assert.equal(sent.action, 'removeCompetitor'); assert.equal(sent.competitor, 'A');
  });
  test('rate rule update: numbers in range, floor ≤ ceiling', async () => {
    const r = await ctx.request('/api/comp-sets/rules', { method: 'PUT', cookie, body: { housr_property: 'Housr 38 Medanta', floor: 1250, target_index: 0.9, notes: 'ok' } });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(ctx.calls[0].init.body).updates, { floor: 1250, target_index: 0.9, notes: 'ok' });
    for (const body of [
      { floor: 1 }, { housr_property: 'X' }, { housr_property: 'X', ytd_arr: 1 }, { housr_property: 'X', target_index: 5 },
      { housr_property: 'X', floor: 'abc' }, { housr_property: 'X', floor: true }, { housr_property: 'X', floor: 3000, ceiling: 2000 }
    ]) await assertJsonError(await ctx.request('/api/comp-sets/rules', { method: 'PUT', cookie, body }), 400);
  });
});
