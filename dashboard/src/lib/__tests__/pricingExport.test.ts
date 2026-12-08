import { describe, expect, it } from 'vitest';
import {
  AVAILABILITY_TEXT, availableFinal, derivePeriodAnalytics, lowestCompetitor, OTA_NAMES, PERIOD_COLUMNS,
  RAW_RECORD_COLUMNS, stayFilePart
} from '../pricingExport';
import { derivePricingComparison } from '../metrics';
import { toCsv } from '../csv';
import { pricingRecords, TODAY } from '../../test/fixtures';

const all = pricingRecords();

describe('helpers', () => {
  it('names the stay selection for file names', () => {
    expect(stayFilePart({ mode: 'night', night: TODAY, from: 'x', to: 'y' })).toBe(TODAY);
    expect(stayFilePart({ mode: 'range', night: TODAY, from: '2026-12-01', to: '2026-12-08' })).toBe('2026-12-01_to_2026-12-08');
  });

  it('returns available finals and the lowest competitor (never Housr)', () => {
    const rows = derivePricingComparison(all.filter(r => r.checkin === TODAY));
    const wakad = rows.find(r => r.property === 'Housr Wakad')!;
    const banjara = rows.find(r => r.property === 'Housr Banjara')!;
    const vizag = rows.find(r => r.property === 'Housr Vizag')!;
    const gachi = rows.find(r => r.property === 'Housr Gachibowli')!;
    expect(availableFinal(wakad, 'housr')).toBe(2000);
    expect(lowestCompetitor(wakad)).toEqual({ site: 'goibibo', price: 2100 });
    expect(availableFinal(banjara, 'goibibo')).toBeNull(); // sold out
    expect(lowestCompetitor(banjara)).toEqual({ site: 'makemytrip', price: 3000 });
    expect(availableFinal(vizag, 'housr')).toBeNull();
    expect(availableFinal(vizag, 'goibibo')).toBeNull(); // not captured
    expect(lowestCompetitor(gachi)).toBeNull();
    expect(OTA_NAMES).toEqual({ housr: 'Housr', makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' });
    expect(AVAILABILITY_TEXT.sold_out).toBe('Sold out');
  });
});

describe('RAW_RECORD_COLUMNS', () => {
  it('exports every captured field with IST times and plain numbers', () => {
    const record = all.find(r => r.site === 'goibibo' && r.couponName === 'GOSTAY')!;
    const csv = toCsv(RAW_RECORD_COLUMNS, [record]).split('\r\n');
    expect(csv[0]).toBe('Captured at (IST),Check-in,Check-out,Property,City,Site,Plan,Listed,Property discount,After discount,Coupon name,Coupon amount,Taxes,Final,Computed total,Mismatch,Sold out,Logged in');
    expect(csv[1]).toBe(`${TODAY} 13:00,${TODAY},2026-12-09,Housr Wakad,Pune,Goibibo,Room only,2300,100,2000,GOSTAY,150,100,2100,2100,NO,NO,NO`);
  });

  it('blanks missing numbers', () => {
    const vizag = all.find(r => r.property === 'Housr Vizag' && r.site === 'housr')!;
    const cells = toCsv(RAW_RECORD_COLUMNS, [vizag]).split('\r\n')[1].split(',');
    expect(cells[13]).toBe(''); // Final
    expect(cells[16]).toBe('YES');
  });
});

describe('derivePeriodAnalytics', () => {
  it('buckets property-nights by check-in week (all cities combined)', () => {
    const rows = derivePeriodAnalytics(all, 'all', 'week');
    expect(rows.map(r => [r.periodStart, r.city])).toEqual([['2026-11-30', 'All'], ['2026-12-07', 'All']]);
    const [prev, cur] = rows;
    expect(prev).toMatchObject({ propertiesPriced: 1, avgHousrFinal: 3000, avgLowestOtaFinal: 2900, housrCheapest: 0, comparable: 1, soldOutListings: 0, totalListings: 2 });
    expect(prev.avgGapPct).toBeCloseTo(100 / 29, 4);
    expect(cur).toMatchObject({
      periodLabel: 'Week of 7 Dec 2026',
      propertiesPriced: 5,
      avgHousrFinal: 2630,
      avgLowestOtaFinal: 2480,
      housrCheapest: 3,
      comparable: 5,
      soldOutListings: 2,
      totalListings: 17
    });
    const expectedGap = ((2000 - 2100) / 2100 + 150 / 3000 + 1000 / 3000 + (1900 - 2000) / 2000 + (2100 - 2300) / 2300) * 100 / 5;
    expect(cur.avgGapPct).toBeCloseTo(expectedGap, 6);
  });

  it('splits by city or filters to one city', () => {
    expect(derivePeriodAnalytics(all, 'each', 'week').map(r => `${r.periodStart} ${r.city}`)).toEqual([
      '2026-11-30 Hyderabad', '2026-12-07 Bengaluru', '2026-12-07 Hyderabad', '2026-12-07 Pune', '2026-12-07 Vizag'
    ]);
    const pune = derivePeriodAnalytics(all, 'Pune', 'month');
    expect(pune).toHaveLength(1);
    expect(pune[0]).toMatchObject({ periodStart: '2026-12-01', periodLabel: 'Dec 2026', city: 'Pune', comparable: 3, housrCheapest: 3 });
  });

  it('returns null averages when nothing is comparable', () => {
    const [row] = derivePeriodAnalytics(all.filter(r => r.property === 'Housr Gachibowli'), 'all', 'day');
    expect(row).toMatchObject({ avgHousrFinal: null, avgLowestOtaFinal: null, avgGapPct: null, comparable: 0, propertiesPriced: 1 });
    expect(derivePeriodAnalytics([], 'all', 'year')).toEqual([]);
  });

  it('has the documented CSV columns', () => {
    expect(PERIOD_COLUMNS.map(c => c.header)).toEqual([
      'Period start', 'Period label', 'City', 'Properties priced', 'Avg Housr final (comparable)',
      'Avg lowest OTA final (comparable)', 'Avg gap %', 'Housr cheapest count', 'Comparable count', 'Sold-out listings', 'Total listings'
    ]);
  });
});
