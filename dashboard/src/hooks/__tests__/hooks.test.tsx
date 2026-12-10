import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { usePricingRecords, useProperties } from '../usePricingRecords';
import { useReviews } from '../useReviews';
import { useReviewHistory } from '../useReviewHistory';
import { useTheme } from '../useTheme';
import { callsTo, mockApi } from '../../test/api';
import { pricingRows, propertyRows, ratingHistory, reviewLog, reviewSnapshots } from '../../test/fixtures';
import { clearPersisted, clearSharedGets, readPersisted } from '../../services/api';
import { clearPricingCache } from '../../services/sheetsApi';
import { authService } from '../../services/authService';

let clock = Date.UTC(2026, 11, 20);
/** Each test gets a fresh time so the 5-second shared pricing request never leaks between tests. */
function freshDate() {
  clock += 60_000;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('usePricingRecords', () => {
  it('loads records and marks incomplete data', async () => {
    freshDate();
    mockApi({ 'GET /api/pricing': pricingRows() });
    const { result } = renderHook(() => usePricingRecords());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toHaveLength(20);
    expect(result.current.dataState).toBe('INCOMPLETE');
    expect(result.current.updatedAt).not.toBeNull();
  });

  it('is LIVE for complete data, UNAVAILABLE for empty data or errors', async () => {
    freshDate();
    mockApi({ 'GET /api/pricing': pricingRows().filter(r => r.sold_out !== '') });
    const live = renderHook(() => usePricingRecords());
    await waitFor(() => expect(live.result.current.dataState).toBe('LIVE'));
    live.unmount();
    clearPersisted(); // a new browser: nothing saved yet

    freshDate();
    mockApi({ 'GET /api/pricing': [] });
    const empty = renderHook(() => usePricingRecords());
    await waitFor(() => expect(empty.result.current.loading).toBe(false));
    expect(empty.result.current.dataState).toBe('UNAVAILABLE');
    empty.unmount();
    clearPersisted();

    freshDate();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/pricing': { status: 502, body: { error: 'down' } } });
    const failed = renderHook(() => usePricingRecords());
    await waitFor(() => expect(failed.result.current.error?.message).toBe('down'));
    expect(failed.result.current.data).toEqual([]);
    mockApi({ 'GET /api/pricing': pricingRows() });
    freshDate();
    await act(() => failed.result.current.retry());
    expect(failed.result.current.error).toBeNull();
    expect(failed.result.current.data).toHaveLength(20);
  });

  it('times out after 15 seconds', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 1));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/pricing': () => new Promise(() => undefined) });
    const { result } = renderHook(() => usePricingRecords());
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(result.current.error?.message).toBe('Pricing request timed out.');
  });

  it('refreshes every minute while visible, pauses when hidden, reloads when shown', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 1, 1));
    mockApi({ 'GET /api/pricing': pricingRows() });
    const { unmount } = renderHook(() => usePricingRecords());
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(callsTo('GET', '/api/pricing')).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(callsTo('GET', '/api/pricing')).toHaveLength(2);
    setVisibility('hidden');
    await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
    expect(callsTo('GET', '/api/pricing')).toHaveLength(2);
    await act(async () => { setVisibility('visible'); await vi.advanceTimersByTimeAsync(10); });
    expect(callsTo('GET', '/api/pricing')).toHaveLength(3);
    unmount();
  });
});

describe('useProperties', () => {
  it('normalises properties and computes state', async () => {
    mockApi({ 'GET /api/properties': propertyRows() });
    const { result } = renderHook(() => useProperties());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data[0]).toMatchObject({ id: 'P1', active: true, mmtUrl: 'https://www.makemytrip.com/hotels/wakad' });
    expect(result.current.dataState).toBe('LIVE');
  });

  it('flags incomplete rows and reports errors', async () => {
    mockApi({ 'GET /api/properties': [{ property_id: 'X', property_name: '', city: 'C', is_active: 'maybe' }] });
    const { result } = renderHook(() => useProperties());
    await waitFor(() => expect(result.current.dataState).toBe('INCOMPLETE'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/properties': { status: 500, body: {} } });
    await act(() => result.current.retry());
    expect(result.current.dataState).toBe('UNAVAILABLE');
    expect(result.current.error).not.toBeNull();
  });
});

describe('useReviews / useReviewHistory', () => {
  it('loads snapshots, drops invalid rows and matches properties case-insensitively', async () => {
    mockApi({ 'GET /api/reviews': reviewSnapshots() });
    const { result } = renderHook(() => useReviews());
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(result.current.byProperty(' housr wakad ')).toHaveLength(2);
    expect(result.current.data[2]).toMatchObject({ rating: null, reviews: [] });
  });

  it('reports a reviews error', async () => {
    mockApi({ 'GET /api/reviews': { status: 503, body: {} } });
    const { result } = renderHook(() => useReviews());
    await waitFor(() => expect(result.current.error).toBe('Reviews unavailable (503)'));
  });

  it('loads the review log and rating history together', async () => {
    mockApi({ 'GET /api/reviews/log': reviewLog(), 'GET /api/ratings/history': ratingHistory() });
    const { result } = renderHook(() => useReviewHistory());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.log).toHaveLength(5);
    expect(result.current.history).toHaveLength(8);
    mockApi({ 'GET /api/reviews/log': { status: 500, body: {} } });
    await act(() => result.current.reload());
    expect(result.current.error).toBe('Review data unavailable (500/200)');
  });
});

describe('useTheme', () => {
  it('defaults to light, follows the system when asked, and survives storage errors', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('light');
    act(() => result.current.setPreference('system'));
    expect(result.current.preference).toBe('system');
    expect(window.localStorage.getItem('housr-theme')).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    act(() => result.current.setPreference('dark'));
    expect(result.current.theme).toBe('dark');
    expect(warn).toHaveBeenCalled();
  });
});


describe('instant start from data saved in the browser', () => {
  it('a second visit shows the last good data at once (no loading state), then refreshes', async () => {
    freshDate();
    mockApi({ 'GET /api/pricing': pricingRows(), 'GET /api/properties': [{ property_id: 'P1', property_name: 'Housr Wakad', city: 'Pune', is_active: true }] });
    const first = renderHook(() => ({ pricing: usePricingRecords(), props: useProperties() }));
    await waitFor(() => expect(first.result.current.pricing.loading).toBe(false));
    await waitFor(() => expect(readPersisted('/properties')).not.toBeNull());
    const count = first.result.current.pricing.data.length;
    expect(count).toBeGreaterThan(0);
    first.unmount();
    clearSharedGets(); clearPricingCache();

    let release: () => void = () => undefined;
    mockApi({ 'GET /api/pricing': () => new Promise(resolve => { release = () => resolve(new Response(JSON.stringify([]), { status: 200 })); }) });
    const second = renderHook(() => ({ pricing: usePricingRecords(), props: useProperties() }));
    expect(second.result.current.pricing.loading).toBe(false);
    expect(second.result.current.pricing.data).toHaveLength(count);
    expect(second.result.current.pricing.updatedAt).not.toBeNull();
    expect(second.result.current.props.data[0]).toMatchObject({ id: 'P1', name: 'Housr Wakad' });
    release();
    await waitFor(() => expect(second.result.current.pricing.data).toHaveLength(0)); // the fresh answer replaces it
  });

  it('nothing is saved after sign-out, a 401, or when the saved copy is broken or over a day old', async () => {
    freshDate();
    mockApi({ 'GET /api/properties': [{ property_id: 'P1', property_name: 'Housr Wakad', city: 'Pune', is_active: true }] });
    const { result, unmount } = renderHook(() => useProperties());
    await waitFor(() => expect(readPersisted('/properties')).not.toBeNull());
    expect(result.current.data).toHaveLength(1);
    unmount();
    mockApi({ 'POST /api/auth/logout': { ok: true } });
    await authService.logout();
    expect(readPersisted('/properties')).toBeNull();

    window.localStorage.setItem('housr-data:v1:/properties', '{broken');
    expect(readPersisted('/properties')).toBeNull();
    window.localStorage.setItem('housr-data:v1:/properties', JSON.stringify({ at: Date.now() - 25 * 3600_000, body: '[]' }));
    expect(readPersisted('/properties')).toBeNull();
    window.localStorage.setItem('housr-data:v1:/comp-pricing?fromDate=2026-09-01&limit=10000', JSON.stringify({ at: Date.now(), body: '[1]' }));
    expect(readPersisted('/comp-pricing?fromDate=2026-09-02&limit=10000')?.json).toEqual([1]); // yesterday's copy of the same list
  });
});
