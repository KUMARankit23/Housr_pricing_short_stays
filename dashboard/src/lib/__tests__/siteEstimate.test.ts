import { describe, expect, it } from 'vitest';
import { cellLink, datedUrl, DEFAULT_GI_RANGE, goibiboOrEstimate, goibiboRanges, rangeFor, type Reading } from '../siteEstimate';
import { cellOf, cellText, cheapestOf } from '../simpleView';
import type { Property } from '../../types/property';

const r = (key: string, checkin: string, site: string, final: number | null, soldOut = false, capturedAt = `${checkin} 10:00:00`): Reading =>
  ({ key, checkin, site, final, soldOut, capturedAt });

/** n nights of MakeMyTrip 1000 and Goibibo 1000 × ratio[i]. */
const pairs = (key: string, ratios: number[]) => ratios.flatMap((x, i) => {
  const day = `2026-12-${String(i + 1).padStart(2, '0')}`;
  return [r(key, day, 'makemytrip', 1000), r(key, day, 'goibibo', Math.round(1000 * x))];
});

describe('Goibibo range from MakeMyTrip', () => {
  it("uses the hotel's own gap (10th–90th percentile) once it has 4 pairs", () => {
    const ranges = goibiboRanges(pairs('a', [1.0, 1.1, 1.2, 1.05, 1.15]), '2026-12-12');
    const a = rangeFor(ranges, 'a');
    expect(a.basis).toBe('hotel');
    expect(a.n).toBe(5);
    expect(a.low).toBeCloseTo(1.0, 2);
    expect(a.high).toBeCloseTo(1.2, 2);
  });

  it('falls back to the gap across all hotels, then to the 3–12 Dec figures', () => {
    const ranges = goibiboRanges([...pairs('a', [0.9, 1.0, 1.1]), ...pairs('b', [1.2, 1.0])], '2026-12-12');
    expect(rangeFor(ranges, 'a').basis).toBe('all');
    expect(rangeFor(ranges, 'zz').n).toBe(5);
    expect(goibiboRanges(pairs('a', [1.0]), '2026-12-12').all).toEqual(DEFAULT_GI_RANGE);
  });

  it('ignores sold out, other nights, readings after the night, old ones and odd gaps; the newest reading wins', () => {
    const rows = [
      ...pairs('a', [1.1, 1.1, 1.1]),
      r('a', '2026-12-04', 'makemytrip', 1000), r('a', '2026-12-04', 'goibibo', 280), // 0.28: a different room, ignored
      r('a', '2026-12-05', 'makemytrip', 1000), r('a', '2026-12-05', 'goibibo', null, true),
      r('a', '2026-12-20', 'makemytrip', 1000), r('a', '2026-12-20', 'goibibo', 1500), // after the night
      r('a', '2026-10-01', 'makemytrip', 1000), r('a', '2026-10-01', 'goibibo', 1500), // older than 30 nights
      r('a', '2026-12-06', 'makemytrip', 900, false, '2026-12-06 09:00:00'),
      r('a', '2026-12-06', 'makemytrip', 1000, false, '2026-12-06 11:00:00'),
      r('a', '2026-12-06', 'goibibo', 1100)
    ];
    const a = rangeFor(goibiboRanges(rows, '2026-12-12'), 'a');
    expect(a.basis).toBe('hotel');
    expect(a.n).toBe(4);
    expect(a.low).toBeCloseTo(1.1, 2);
    expect(a.high).toBeCloseTo(1.1, 2);
  });

  it('keeps a real Goibibo reading; otherwise sold out per MakeMyTrip, or a range rounded to ₹10', () => {
    const range = { low: 0.88, high: 1.23, n: 9, basis: 'hotel' as const };
    expect(goibiboOrEstimate({ kind: 'price', amount: 2100 }, { kind: 'price', amount: 2000 }, range)).toEqual({ kind: 'price', amount: 2100 });
    expect(goibiboOrEstimate({ kind: 'none' }, { kind: 'sold_out', site: 'makemytrip', at: '2026-12-12 13:05:00' }, range))
      .toEqual({ kind: 'sold_out', site: 'makemytrip', at: '2026-12-12 13:05:00', estimated: true });
    const est = goibiboOrEstimate({ kind: 'none' }, { kind: 'price', amount: 2000 }, range);
    expect(est).toEqual({ kind: 'range', low: 1760, high: 2460, from: 2000, basis: 'hotel' });
    expect(cellText(est)).toBe('≈ ₹1,760–2,460');
    expect(cheapestOf([est, { kind: 'price', amount: 2500 }])).toBe(2500);
    expect(goibiboOrEstimate({ kind: 'none' }, { kind: 'none' }, range)).toEqual({ kind: 'none' });
  });
});

describe('links to check a reading', () => {
  it('opens the page for that night, in each site’s date format', () => {
    expect(datedUrl('makemytrip', 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1&city=CTGGN', '2026-12-31'))
      .toBe('https://www.makemytrip.com/hotels/hotel-details/?hotelId=1&city=CTGGN&checkin=12312026&checkout=01012027');
    expect(datedUrl('goibibo', 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=9', '2026-12-12'))
      .toBe('https://www.goibibo.com/hotels/hotel-details/?giHotelId=9&checkin=20261212&checkout=20261213&roomString=1-2-0');
    expect(datedUrl('housr', 'https://letsbook.me/booking/housrqcity', '2026-12-12'))
      .toBe('https://letsbook.me/booking/housrqcity?checkin=2026-12-12&checkout=2026-12-13');
    expect(datedUrl('makemytrip', '', '2026-12-12')).toBeNull();
    expect(datedUrl('makemytrip', 'not a url', '2026-12-12')).toBeNull();
  });

  it('a sold-out links to the site it was seen on (MakeMyTrip for an estimated Goibibo); prices have no link', () => {
    const p = { id: '1', name: 'Housr Wakad', city: 'Pune', active: true, mmtUrl: 'https://www.makemytrip.com/h/?hotelId=1', goibiboUrl: 'https://www.goibibo.com/h/?giHotelId=2' } as Property;
    const seen = cellOf({ final: null, soldOut: 'YES', site: 'makemytrip', capturedAt: '2026-12-12 13:05:00' });
    expect(cellLink(goibiboOrEstimate({ kind: 'none' }, seen, DEFAULT_GI_RANGE), 'goibibo', p, '2026-12-12')).toContain('makemytrip.com');
    expect(cellLink({ kind: 'sold_out', site: 'goibibo' }, 'goibibo', p, '2026-12-12')).toContain('goibibo.com');
    expect(cellLink({ kind: 'price', amount: 1 }, 'goibibo', p, '2026-12-12')).toBeNull();
  });
});
