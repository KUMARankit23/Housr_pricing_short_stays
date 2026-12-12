import { describe, expect, it, vi } from 'vitest';
import { cellOf, cheapestOf, lastNights, asOfDay, latestPropertyRows } from '../simpleView';
import type { PricingRecord } from '../../types/pricing';

// The test setup switches the 15-property limit off for other tests; use the real module here.
const real = await vi.importActual<typeof import('../portfolio')>('../portfolio');

describe('portfolio (the 15 properties)', () => {
  it('keeps only the listed properties, ignoring case, spaces and punctuation', () => {
    expect(real.TRACKED_PROPERTIES).toHaveLength(15);
    expect(real.isTrackedProperty('housr wakad')).toBe(true);
    expect(real.isTrackedProperty('Housr Coliving South City - I')).toBe(true);
    expect(real.isTrackedProperty('Housr Banjara')).toBe(false);
    expect(real.isTrackedProperty(null)).toBe(false);
    expect(real.onlyTracked([{ p: 'HSR-1' }, { p: 'Other' }], r => r.p)).toEqual([{ p: 'HSR-1' }]);
  });

  it('knows each property’s city and spells cities one way', () => {
    expect(real.CITIES).toEqual(['Bangalore', 'Gurugram', 'Hyderabad', 'Pune', 'Vizag']);
    expect(real.cityOfProperty('Housr Q City')).toBe('Hyderabad');
    expect(real.cityOfProperty('Housr Sector 42', 'Gurgaon')).toBe('Gurugram');
    expect(real.cityOfProperty('Some Hotel', 'Bengaluru')).toBe('Bangalore');
    expect(real.canonicalCity('Visakhapatnam')).toBe('Vizag');
    expect(real.canonicalCity('pune')).toBe('Pune');
    expect(real.canonicalCity('')).toBe('');
  });

  it('sorts by the agreed order, others last', () => {
    expect(['Zeta', 'Housr 36 Coliving', 'Housr Wakad', 'Alpha'].sort(real.byPortfolioOrder))
      .toEqual(['Housr Wakad', 'Housr 36 Coliving', 'Alpha', 'Zeta']);
  });
});

describe('simpleView helpers', () => {
  const rec = (over: Partial<PricingRecord>): PricingRecord => ({
    capturedAt: '2026-12-08 10:00:00', checkin: '2026-12-08', checkout: '2026-12-09', property: 'Housr Wakad', city: 'Pune', site: 'housr', soldOut: 'NO', ...over
  });

  it('reads a price, sold out or nothing', () => {
    expect(cellOf(rec({ final: 1200 }))).toEqual({ kind: 'price', amount: 1200 });
    // A sold-out says where and when it was seen, so it can be checked.
    expect(cellOf(rec({ final: 1200, soldOut: 'YES' }))).toEqual({ kind: 'sold_out', site: 'housr', at: '2026-12-08 10:00:00' });
    expect(cellOf({ final: null, soldOut: true })).toEqual({ kind: 'sold_out' });
    expect(cellOf(rec({ final: 0 }))).toEqual({ kind: 'none' });
    expect(cellOf(undefined)).toEqual({ kind: 'none' });
    expect(cheapestOf([{ kind: 'price', amount: 3 }, { kind: 'sold_out' }, { kind: 'price', amount: 2 }])).toBe(2);
    expect(cheapestOf([{ kind: 'none' }])).toBeNull();
  });

  it('keeps the newest row per property and site for one night', () => {
    const rows = latestPropertyRows([
      rec({ final: 1, capturedAt: '2026-12-08 09:00:00' }),
      rec({ final: 2, capturedAt: '2026-12-08 11:00:00' }),
      rec({ final: 3, capturedAt: '2026-12-08 10:00:00' }),
      rec({ final: 4, checkin: '2026-12-07' })
    ], '2026-12-08');
    expect(rows.get('housr wakad|housr')?.final).toBe(2);
    expect(rows.size).toBe(1);
  });

  it('lists the last 7 nights and finds the value on a day', () => {
    expect(lastNights('2026-12-02')).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26']);
    const pts = [
      { day: '2026-12-01', capturedAt: '2026-12-01T01:00:00Z', v: 1 },
      { day: '2026-12-03', capturedAt: '2026-12-03T01:00:00Z', v: 3 }
    ];
    expect(asOfDay(pts, '2026-12-02')?.v).toBe(1);
    expect(asOfDay(pts, '2026-12-05')?.v).toBe(3);
    expect(asOfDay(pts, '2026-11-30')).toBeUndefined();
  });
});
