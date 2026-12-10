import { describe, expect, it, vi } from 'vitest';
import { apiFetch, apiUrl } from '../api';
import { authService, NETWORK_ERROR } from '../authService';
import { sheetsApi } from '../sheetsApi';
import { propertyService } from '../propertyService';
import { pricingService } from '../pricingService';
import { calls, callsTo, json, mockApi } from '../../test/api';
import { pricingRecords, pricingRows, propertyRows, TODAY } from '../../test/fixtures';
import type { PricingRecord } from '../../types/pricing';

describe('apiFetch', () => {
  it('calls same-origin /api with the CSRF header and JSON content type for bodies', async () => {
    mockApi({ 'POST /api/x': { ok: true } });
    expect(apiUrl('//auth/me')).toBe('/api/auth/me');
    await apiFetch('/x', { method: 'POST', body: '{}' });
    const [call] = calls;
    expect(call.url).toBe('/api/x');
    expect(call.headers.get('X-Requested-With')).toBe('housr-dashboard');
    expect(call.headers.get('Content-Type')).toBe('application/json');
  });

  it('keeps an explicit content type and omits it without a body', async () => {
    mockApi({ 'GET /api/y': [] , 'POST /api/y': {} });
    await apiFetch('y');
    await apiFetch('y', { method: 'POST', body: 'a=1', headers: { 'Content-Type': 'text/plain' } });
    expect(calls[0].headers.get('Content-Type')).toBeNull();
    expect(calls[0].headers.get('X-Requested-With')).toBe('housr-dashboard');
    expect(calls[1].headers.get('Content-Type')).toBe('text/plain');
  });
});

describe('authService', () => {
  it('logs in with ID and password in one request', async () => {
    mockApi({ 'POST /api/auth/login': { ok: true, message: 'Signed in' } });
    expect(await authService.login('housr-admin', 'pw')).toEqual({ ok: true, message: 'Signed in' });
    expect(callsTo('POST', '/api/auth/login')[0].body).toEqual({ user_id: 'housr-admin', password: 'pw' });
    expect(callsTo('POST', '/api/auth/verify')).toHaveLength(0);
  });

  it('a 200 login with a non-JSON body still counts as signed in', async () => {
    mockApi({ 'POST /api/auth/login': () => new Response('OK', { status: 200 }) });
    await expect(authService.login('a', 'b')).resolves.toEqual({ ok: true, message: 'Signed in' });
  });

  it('turns every failure into a readable message', async () => {
    const cases: Array<[() => Response, string]> = [
      [() => json(401, { error: 'ID or password is incorrect.' }), 'ID or password is incorrect.'],
      [() => json(400, { message: 'Only a message field' }), 'Only a message field'],
      [() => json(429, {}), 'Too many attempts. Please wait 15 minutes and try again.'],
      [() => json(503, { error: 'Service is not configured yet.' }), 'The server is not set up yet. Ask the admin to check the backend settings.'],
      [() => new Response('<html>', { status: 500 }), 'The server had a problem. Please try again in a minute.'],
      [() => new Response('<html>', { status: 504 }), 'The server had a problem. Please try again in a minute.'],
      [() => json(400, { error: '   ' }), 'Sign-in failed. Please try again.'],
      [() => json(400, { error: 42 }), 'Sign-in failed. Please try again.']
    ];
    for (const [respond, message] of cases) {
      mockApi({ 'POST /api/auth/login': respond });
      await expect(authService.login('a', 'b')).rejects.toThrow(message);
    }
  });

  it('network failure → a clear offline message (login and /me)', async () => {
    mockApi({ 'POST /api/auth/login': () => { throw new TypeError('Failed to fetch'); }, 'GET /api/auth/me': () => { throw new TypeError('Failed to fetch'); } });
    await expect(authService.login('a', 'b')).rejects.toThrow(NETWORK_ERROR);
    await expect(authService.getMe()).rejects.toThrow(NETWORK_ERROR);
  });

  it('maps 401 on /me to UNAUTHORIZED and other errors to their message', async () => {
    mockApi({ 'GET /api/auth/me': { status: 401, body: { error: 'Unauthorized' } } });
    await expect(authService.getMe()).rejects.toThrow('UNAUTHORIZED');
    mockApi({ 'GET /api/auth/me': { status: 503, body: { error: 'Service is not configured yet.' } } });
    await expect(authService.getMe()).rejects.toThrow('The server is not set up yet. Ask the admin to check the backend settings.');
    mockApi({ 'GET /api/auth/me': { status: 502, body: { error: 'Could not reach the data source.' } } });
    await expect(authService.getMe()).rejects.toThrow('Could not reach the data source.');
    mockApi({ 'GET /api/auth/me': { user_id: 'housr-admin', created_at: 5 } });
    await expect(authService.getMe()).resolves.toEqual({ user_id: 'housr-admin', created_at: 5 });
  });

  it('logout never throws, even offline', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'POST /api/auth/logout': () => { throw new TypeError('Failed to fetch'); } });
    await expect(authService.logout()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });

  it('logs out and reports failures without throwing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'POST /api/auth/logout': { status: 500, body: {} } });
    await expect(authService.logout()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });
});

describe('sheetsApi', () => {
  it('maps snake_case pricing rows and normalises sold-out values', async () => {
    mockApi({ 'GET /api/pricing': pricingRows() });
    const records = await sheetsApi.getPricingRecords({ property: 'Housr Wakad', city: 'Pune', site: 'housr', fromDate: TODAY, toDate: TODAY });
    expect(callsTo('GET', '/api/pricing')[0].url).toBe(`/api/pricing?property=Housr+Wakad&city=Pune&site=housr&fromDate=${TODAY}&toDate=${TODAY}`);
    expect(records[0]).toMatchObject({ capturedAt: `${TODAY} 09:00:00`, propertyDiscount: 100, afterDiscount: 2400, soldOut: 'NO' });
    expect(records.find(r => r.property === 'Housr Koramangala' && r.checkin !== TODAY)?.soldOut).toBe('UNKNOWN');
  });

  it('shares one unfiltered request for 15 seconds (unless asked for fresh data) and asks for 10,000 rows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T08:00:00Z'));
    mockApi({ 'GET /api/pricing': pricingRows() });
    const [a, b] = await Promise.all([sheetsApi.getPricingRecords(), sheetsApi.getPricingRecords()]);
    expect(a).toBe(b);
    expect(callsTo('GET', '/api/pricing')).toHaveLength(1);
    expect(callsTo('GET', '/api/pricing')[0].url).toBe('/api/pricing?limit=10000');
    vi.setSystemTime(new Date('2026-12-08T08:00:14Z'));
    await sheetsApi.getPricingRecords();
    expect(callsTo('GET', '/api/pricing')).toHaveLength(1);
    vi.setSystemTime(new Date('2026-12-08T08:00:16Z'));
    await sheetsApi.getPricingRecords();
    expect(callsTo('GET', '/api/pricing')).toHaveLength(2);
    await sheetsApi.getPricingRecords(undefined, { fresh: true });
    expect(callsTo('GET', '/api/pricing')).toHaveLength(3);
  });

  it('drops the shared request after a failure so the next call retries', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T08:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/pricing': { status: 502, body: { error: 'Could not reach the pricing data source.' } } });
    await expect(sheetsApi.getPricingRecords()).rejects.toThrow('Could not reach the pricing data source.');
    mockApi({ 'GET /api/pricing': [] });
    await expect(sheetsApi.getPricingRecords()).resolves.toEqual([]);
  });

  it('uses the status text when the error body is empty', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/trends': () => new Response('nope', { status: 500, statusText: 'Server Error' }) });
    await expect(sheetsApi.getPricingTrends('Housr Wakad', 'housr')).rejects.toThrow('API error: Server Error');
    mockApi({ 'GET /api/trends': { points: [] } });
    await expect(sheetsApi.getPricingTrends('Housr Wakad', 'housr')).resolves.toEqual({ points: [] });
    expect(callsTo('GET', '/api/trends')[1].url).toBe('/api/trends?property=Housr+Wakad&site=housr');
  });

  it('maps properties and parses active flags', async () => {
    mockApi({ 'GET /api/properties': [...propertyRows(), { property_id: 7, property_name: 'Odd', is_active: 'maybe', housr_property_id: 12, notes: null }, 'junk'] });
    const props = await sheetsApi.getProperties();
    expect(props.map(p => p.active)).toEqual([true, true, true, true, false, null, null]);
    expect(props[0]).toMatchObject({ id: 'P1', name: 'Housr Wakad', mmtUrl: 'https://www.makemytrip.com/hotels/wakad' });
    expect(props[5]).toMatchObject({ id: '7', city: '', housrPropertyId: 12, notes: null, housrUrl: undefined });
    expect(props[6]).toMatchObject({ id: '', name: '' });
  });

  it('rejects a non-array properties response', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/properties': { not: 'array' } });
    await expect(sheetsApi.getProperties()).rejects.toThrow('Invalid properties response.');
  });

  it('builds the latest snapshot per property and check-in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T08:00:00Z'));
    mockApi({ 'GET /api/pricing': pricingRows() });
    const latest = await sheetsApi.getLatestPropertyPricing();
    const wakad = latest.find(p => p.property === 'Housr Wakad' && p.checkin === TODAY)!;
    expect(wakad.housr).toMatchObject({ final: 2000, status: 'available' });
    expect(latest.find(p => p.property === 'Housr Banjara' && p.checkin === TODAY)?.goibibo?.status).toBe('sold_out');
  });

  it('keeps the phase 2C placeholders explicit', async () => {
    await expect(sheetsApi.addProperty({} as never)).resolves.toMatchObject({ ok: false });
    await expect(sheetsApi.updateProperty('1', {})).resolves.toMatchObject({ ok: false });
    await expect(sheetsApi.deleteProperty('1')).resolves.toMatchObject({ ok: false });
  });
});

describe('propertyService', () => {
  it('creates a property with name and city only', async () => {
    mockApi({ 'POST /api/properties': { status: 201, body: { ok: true, data: { property_id: 'P9' } } } });
    await expect(propertyService.createProperty({ name: 'Housr New', city: 'Goa', housrUrl: 'https://housrstays.com/x' }))
      .resolves.toEqual({ ok: true, id: 'P9', message: 'Property "Housr New" created successfully' });
    expect(callsTo('POST', '/api/properties')[0].body).toEqual({ property_name: 'Housr New', city: 'Goa' });
  });

  it('maps link updates to API field names and encodes the id', async () => {
    mockApi({ 'PUT /api/properties/P%201': { ok: true } });
    await propertyService.updateProperty('P 1', { housrUrl: 'https://housrstays.com/a', mmtUrl: '', goibiboUrl: undefined });
    const call = callsTo('PUT', '/api/properties/P%201')[0];
    expect(call.body).toEqual({ housr_url: 'https://housrstays.com/a', makemytrip_url: '' });
    expect(call.headers.get('X-Requested-With')).toBe('housr-dashboard');
  });

  it('returns API errors and network failures as messages', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({
      'POST /api/properties': { status: 400, body: { error: 'city is required' } },
      'PUT /api/properties/P1': { status: 400, body: { error: 'housr_url must be a valid URL' } },
      'DELETE /api/properties/P1': () => Promise.reject(new TypeError('Failed to fetch'))
    });
    await expect(propertyService.createProperty({ name: 'x', city: '' })).resolves.toEqual({ ok: false, message: 'city is required' });
    await expect(propertyService.updateProperty('P1', { housrUrl: 'x' })).resolves.toEqual({ ok: false, message: 'housr_url must be a valid URL' });
    await expect(propertyService.deleteProperty('P1')).resolves.toEqual({ ok: false, message: 'Error deleting property' });
    mockApi({ 'DELETE /api/properties/P1': { ok: true } });
    await expect(propertyService.deleteProperty('P1')).resolves.toMatchObject({ ok: true });
    mockApi({ 'DELETE /api/properties/P1': { ok: false } });
    await expect(propertyService.deleteProperty('P1')).resolves.toEqual({ ok: false, message: 'Failed to delete property' });
  });

  it('toggles active status from the current value', async () => {
    mockApi({ 'GET /api/properties': propertyRows(), 'PUT /api/properties/P1': { ok: true }, 'PUT /api/properties/P5': { ok: false, error: 'nope' } });
    await expect(propertyService.togglePropertyActive('P1')).resolves.toEqual({ ok: true, message: 'Property deactivated' });
    expect(callsTo('PUT', '/api/properties/P1')[0].body).toEqual({ is_active: false });
    await expect(propertyService.togglePropertyActive('P5')).resolves.toEqual({ ok: false, message: 'nope' });
    await expect(propertyService.togglePropertyActive('missing')).resolves.toEqual({ ok: false, message: 'Property not found' });
    await expect(propertyService.getProperty('P2')).resolves.toMatchObject({ name: 'Housr Banjara' });
  });

  it('refuses to toggle an unknown status', async () => {
    mockApi({ 'GET /api/properties': [{ property_id: 'Q', property_name: 'Q', city: 'Q', is_active: 'maybe' }] });
    await expect(propertyService.togglePropertyActive('Q')).resolves.toEqual({ ok: false, message: 'Property status is unavailable.' });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/properties': () => Promise.reject(new Error('offline')) });
    await expect(propertyService.togglePropertyActive('Q')).resolves.toEqual({ ok: false, message: 'Error toggling property status' });
  });

  it('reports network errors on create and update', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({}, () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(propertyService.createProperty({ name: 'a', city: 'b' })).resolves.toEqual({ ok: false, message: 'Error creating property' });
    await expect(propertyService.updateProperty('P1', {})).resolves.toEqual({ ok: false, message: 'Error updating property' });
    expect(json(200, {}).status).toBe(200);
  });
});

describe('pricingService', () => {
  const records = pricingRecords();

  it('compares OTAs and finds the lowest available price', () => {
    expect(pricingService.calculateOtaComparison(records, 'Housr Wakad', TODAY)).toEqual({ housr: 2000, makemytrip: 2200, goibibo: 2100 });
    expect(pricingService.findLowestOta(records, 'Housr Banjara', TODAY)?.final).toBe(3000);
    expect(pricingService.findLowestOta(records, 'Nope', TODAY)).toBeNull();
    expect(pricingService.calculateHousrDifference(2000, 2100)).toBe(100);
    expect(pricingService.calculateHousrDifference(undefined, 2100)).toBeNull();
  });

  it('generates insights', () => {
    const insights = pricingService.generateInsights(records);
    expect(insights.map(i => i.title)).toEqual(['Sold Out Properties', 'Price Validation Warnings', 'Price Competitive Opportunities']);
    const missing = pricingService.generateInsights([{ ...records[0], final: undefined }]);
    expect(missing.map(i => i.title)).toEqual(['Missing Prices']);
  });

  it('validates records', () => {
    const base: PricingRecord = { ...records[1] };
    expect(pricingService.validatePricingRecord(base)).toEqual([]);
    expect(pricingService.validatePricingRecord({ ...base, final: undefined })).toEqual(['Missing final price for available property']);
    expect(pricingService.validatePricingRecord({ ...base, final: 0 })).toEqual(['Final price is 0 - likely a data entry error']);
    expect(pricingService.validatePricingRecord({ ...base, afterDiscount: 0 })).toEqual(['After discount is 0 - check discount calculation']);
    expect(pricingService.validatePricingRecord({ ...base, final: 5000 })).toEqual(['Computation mismatch: 2000 calculated vs 5000 final']);
  });
});
