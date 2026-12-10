import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PropertyFilterProvider } from '../usePropertyFilter';
import { sameProperty, usePropertyFilter } from '../propertyFilterContext';
import { usePricingRecords, useProperties } from '../usePricingRecords';
import { useReviews } from '../useReviews';
import { useReviewHistory } from '../useReviewHistory';
import { useCompSets } from '../useCompSets';
import { mockApi } from '../../test/api';
import { pricingRows, propertyRows, ratingHistory, reviewLog, reviewSnapshots } from '../../test/fixtures';

let clock = Date.UTC(2027, 0, 5);
function freshDate() {
  clock += 60_000;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
}

const wrapper = ({ children }: { children: ReactNode }) => <PropertyFilterProvider>{children}</PropertyFilterProvider>;

const COMP_SETS = {
  competitors: [
    { comp_id: 'C1', comp_set_id: 'HYD-2', competitor: 'Hotel Kondapur Inn', city: 'Hyderabad' },
    { comp_id: 'C2', comp_set_id: 'PUN-1', competitor: 'Wakad Suites', city: 'Pune' },
    { comp_id: 'C3', comp_set_id: 'PUN-1', competitor: 'Hinjewadi Stay', city: 'Pune' }
  ],
  rules: [
    { comp_set_id: 'HYD-2', housr_property: 'Housr 38 Kondapur' },
    { comp_set_id: 'HYD-2', housr_property: 'Housr 50 Sia Life' }, // shared comp set
    { comp_set_id: 'pun-1', housr_property: 'Housr Wakad' }
  ]
};
const COMP_PRICES = [
  { comp_id: 'C1', comp_set_id: 'HYD-2', competitor: 'Hotel Kondapur Inn', site: 'makemytrip', checkin: '2027-01-05', final: 2000 },
  { comp_id: 'C2', comp_set_id: 'PUN-1', competitor: 'Wakad Suites', site: 'goibibo', checkin: '2027-01-05', final: 1800 }
];

describe('sameProperty', () => {
  it('ignores case and spacing, and the city only when one side has none', () => {
    expect(sameProperty('  housr  WAKAD ', 'pune', { name: 'Housr Wakad', city: 'Pune' })).toBe(true);
    expect(sameProperty('Housr Wakad', '', { name: 'Housr Wakad', city: 'Pune' })).toBe(true);
    expect(sameProperty('Housr Wakad', 'Pune', { name: 'Housr Wakad', city: '' })).toBe(true);
    expect(sameProperty('Housr Wakad', 'Mumbai', { name: 'Housr Wakad', city: 'Pune' })).toBe(false);
    expect(sameProperty('Housr Wakad 2', 'Pune', { name: 'Housr Wakad', city: 'Pune' })).toBe(false);
    expect(sameProperty(null, null, { name: 'Housr Wakad', city: 'Pune' })).toBe(false);
  });
});

describe('PropertyFilterProvider', () => {
  it('selects, clears, ignores blank names and remembers the choice for the tab session', () => {
    window.sessionStorage.clear();
    const first = renderHook(() => usePropertyFilter(), { wrapper });
    expect(first.result.current.selected).toBeNull();
    expect(first.result.current.matches('Anything', 'Anywhere')).toBe(true);
    act(() => first.result.current.select({ name: '   ', city: 'Pune' }));
    expect(first.result.current.selected).toBeNull();
    act(() => first.result.current.select({ name: ' Housr Wakad ', city: ' Pune ' }));
    expect(first.result.current.selected).toEqual({ name: 'Housr Wakad', city: 'Pune' });
    expect(first.result.current.matches('Housr Koramangala', 'Bengaluru')).toBe(false);
    first.unmount();

    // A reload in the same tab keeps it
    const second = renderHook(() => usePropertyFilter(), { wrapper });
    expect(second.result.current.selected).toEqual({ name: 'Housr Wakad', city: 'Pune' });
    act(() => second.result.current.clear());
    expect(window.sessionStorage.getItem('housr-property-filter')).toBeNull();
  });

  it('survives broken or tampered storage', () => {
    window.sessionStorage.setItem('housr-property-filter', '{not json');
    expect(renderHook(() => usePropertyFilter(), { wrapper }).result.current.selected).toBeNull();
    window.sessionStorage.setItem('housr-property-filter', JSON.stringify({ name: 42 }));
    expect(renderHook(() => usePropertyFilter(), { wrapper }).result.current.selected).toBeNull();
    window.sessionStorage.clear();
  });

  it('without a provider nothing is filtered (and select is a no-op)', () => {
    const { result } = renderHook(() => usePropertyFilter());
    expect(result.current.selected).toBeNull();
    expect(result.current.matches('x')).toBe(true);
    expect(() => result.current.select({ name: 'x', city: '' })).not.toThrow();
  });
});

describe('data hooks follow the property filter', () => {
  function renderWithFilter<T>(hook: () => T) {
    window.sessionStorage.clear();
    return renderHook(() => ({ filter: usePropertyFilter(), value: hook() }), { wrapper });
  }

  it('pricing rows', async () => {
    freshDate();
    mockApi({ 'GET /api/pricing': pricingRows() });
    const { result } = renderWithFilter(() => usePricingRecords());
    await waitFor(() => expect(result.current.value.loading).toBe(false));
    const total = result.current.value.data.length;
    act(() => result.current.filter.select({ name: 'Housr Wakad', city: 'Pune' }));
    const rows = result.current.value.data;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(total);
    expect(rows.every(r => r.property === 'Housr Wakad' && r.city === 'Pune')).toBe(true);
    act(() => result.current.filter.clear());
    expect(result.current.value.data).toHaveLength(total);
  });

  it('properties: filtered by default, all of them for the search', async () => {
    freshDate();
    mockApi({ 'GET /api/properties': propertyRows() });
    const { result } = renderWithFilter(() => ({ some: useProperties(), all: useProperties({ all: true }) }));
    await waitFor(() => expect(result.current.value.all.loading).toBe(false));
    act(() => result.current.filter.select({ name: 'Housr Banjara', city: 'Hyderabad' }));
    expect(result.current.value.some.data.map(p => p.name)).toEqual(['Housr Banjara']);
    expect(result.current.value.all.data).toHaveLength(propertyRows().length);
  });

  it('review snapshots, review log and rating history', async () => {
    freshDate();
    mockApi({ 'GET /api/reviews': reviewSnapshots(), 'GET /api/reviews/log': reviewLog(), 'GET /api/ratings/history': ratingHistory() });
    const { result } = renderWithFilter(() => ({ snap: useReviews(), hist: useReviewHistory() }));
    await waitFor(() => expect(result.current.value.snap.data.length).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.value.hist.loading).toBe(false));
    act(() => result.current.filter.select({ name: 'Housr Wakad', city: 'Pune' }));
    const { snap, hist } = result.current.value;
    expect(snap.data.length).toBeGreaterThan(0);
    expect(snap.data.every(s => s.property === 'Housr Wakad')).toBe(true);
    expect(snap.byProperty('Housr Koramangala')).toEqual([]);
    expect(hist.log.every(r => r.property === 'Housr Wakad')).toBe(true);
    expect(hist.history.every(r => r.property === 'Housr Wakad')).toBe(true);
  });

  it('comp sets: only the chosen property’s rules, competitors and prices (shared sets hide the other property)', async () => {
    freshDate();
    mockApi({ 'GET /api/comp-sets': COMP_SETS, 'GET /api/comp-pricing': COMP_PRICES });
    const { result } = renderWithFilter(() => useCompSets());
    await waitFor(() => expect(result.current.value.loading).toBe(false));
    expect(result.current.value.competitors).toHaveLength(3);

    act(() => result.current.filter.select({ name: 'Housr 38 Kondapur', city: 'Hyderabad' }));
    let v = result.current.value;
    expect(v.rules.map(r => r.housrProperty)).toEqual(['Housr 38 Kondapur']);
    expect(v.competitors.map(c => c.compId)).toEqual(['C1']);
    expect(v.prices.map(p => p.compId)).toEqual(['C1']);

    act(() => result.current.filter.select({ name: 'Housr Wakad', city: 'Pune' }));
    v = result.current.value;
    expect(v.competitors.map(c => c.compId)).toEqual(['C2', 'C3']);
    expect(v.prices.map(p => p.compId)).toEqual(['C2']);

    act(() => result.current.filter.select({ name: 'Housr Banjara', city: 'Hyderabad' })); // no comp set yet
    v = result.current.value;
    expect([v.rules, v.competitors, v.prices]).toEqual([[], [], []]);
  });
});
