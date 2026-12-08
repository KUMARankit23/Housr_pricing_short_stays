import { describe, expect, it } from 'vitest';
import {
  availabilityOf, deriveAvailabilityCounts, deriveLatestAvailabilityRows, deriveLatestChartRows, deriveOverviewMetrics,
  derivePriceGapSummary, derivePriceGaps, derivePricingComparison, derivePricingIntelligenceRows, deriveTrendData,
  hasIncompletePricingData, type PropertyIdentity
} from '../metrics';
import { pricingRecords, TODAY } from '../../test/fixtures';
import { addDays } from '../stayDate';
import type { PricingRecord } from '../../types/pricing';

const all = pricingRecords();
const tonight = all.filter(r => r.checkin === TODAY);
const props: PropertyIdentity[] = [
  { id: 'P1', name: 'Housr Wakad', city: 'Pune' },
  { id: 'P2', name: 'Housr Banjara', city: 'Hyderabad' },
  { id: 'P3', name: 'Housr Koramangala', city: 'Bengaluru' },
  { id: 'P4', name: 'Housr Vizag', city: 'Vizag' },
  { id: 'P5', name: 'Housr Gachibowli', city: 'Hyderabad' }
];
const rec = (over: Partial<PricingRecord>): PricingRecord => ({
  capturedAt: '2026-12-08 10:00:00', checkin: TODAY, checkout: addDays(TODAY, 1), property: 'X', city: 'C', site: 'housr', soldOut: 'NO', final: 1000, ...over
});

describe('availabilityOf', () => {
  it('maps sold-out flags', () => {
    expect(availabilityOf(rec({ soldOut: 'NO' }))).toBe('available');
    expect(availabilityOf(rec({ soldOut: 'YES' }))).toBe('sold_out');
    expect(availabilityOf(rec({ soldOut: 'UNKNOWN' }))).toBe('unknown');
    expect(availabilityOf(rec({ soldOut: ' no ' as PricingRecord['soldOut'] }))).toBe('available');
    expect(availabilityOf(undefined)).toBe('unknown');
  });
});

describe('derivePricingComparison', () => {
  const rows = derivePricingComparison(all);
  const find = (property: string, checkin = TODAY) => rows.find(r => r.property === property && r.checkin === checkin)!;

  it('groups one row per property, city and check-in', () => {
    expect(rows).toHaveLength(9);
  });

  it('keeps the latest capture per site', () => {
    const wakad = find('Housr Wakad');
    expect(wakad.records.housr?.final).toBe(2000);
    expect(wakad.capturedAt).toBe(`${TODAY} 13:00:00`);
  });

  it('picks the lowest available final across all sites, ignoring sold-out prices', () => {
    expect(find('Housr Wakad').lowestOTA).toEqual({ site: 'housr', price: 2000 });
    expect(find('Housr Banjara').lowestOTA).toEqual({ site: 'makemytrip', price: 3000 }); // goibibo 2500 is sold out
    expect(find('Housr Vizag').housrAvailability).toBe('sold_out');
    expect(find('Housr Koramangala', addDays(TODAY, -1)).housrAvailability).toBe('unknown');
    expect(find('Housr Koramangala', addDays(TODAY, -1)).lowestOTA).toBeNull();
  });

  it('ignores zero, negative and non-finite prices', () => {
    const [row] = derivePricingComparison([rec({ final: 0 }), rec({ site: 'makemytrip', final: -5 }), rec({ site: 'goibibo', final: Number.NaN })]);
    expect(row.lowestOTA).toBeNull();
  });
});

describe('derivePricingIntelligenceRows (10% rule)', () => {
  const rows = derivePricingIntelligenceRows(derivePricingComparison(tonight));
  const find = (property: string) => rows.find(r => r.property === property)!;

  it('flags Housr above the 90% target and computes the cut', () => {
    const wakad = find('Housr Wakad');
    expect(wakad.lowestCompetitor).toEqual({ site: 'goibibo', price: 2100 });
    expect(wakad.websiteFinal).toBe(2000);
    expect(wakad.websiteTarget).toBeCloseTo(1890);
    expect(wakad.priceCutNeeded).toBeCloseTo(110);
    expect(wakad.websiteCheaperThanOTA).toBeCloseTo(4.7619, 3);
    expect(wakad.status).toBe('Website too high');
    expect(wakad.remarks).toEqual([{ site: 'goibibo', kind: 'coupon', name: 'GOSTAY', amount: 150 }]);
  });

  it('describes sold-out, mismatch and missing sources', () => {
    expect(find('Housr Banjara').remarks).toEqual([{ site: 'goibibo', kind: 'sold_out', listed: 2800 }]);
    expect(find('Housr Koramangala').remarks).toEqual([{ site: 'makemytrip', kind: 'mismatch' }]);
    expect(find('Housr Vizag')).toMatchObject({ status: 'No website rate', websiteFinal: null, priceCutNeeded: null });
    expect(find('Housr Vizag').remarks).toEqual([{ site: 'housr', kind: 'sold_out', listed: 1800 }, { site: 'goibibo', kind: 'missing_record' }]);
    expect(find('Housr Gachibowli')).toMatchObject({ status: 'No competitor rate', websiteTarget: null, lowestCompetitor: null });
  });

  it('meets the target when Housr is at least 10% below and reports unknown / missing finals', () => {
    const [met] = derivePricingIntelligenceRows(derivePricingComparison([
      rec({ final: 900 }), rec({ site: 'makemytrip', final: 1000 }), rec({ site: 'goibibo', soldOut: 'UNKNOWN' })
    ]));
    expect(met.status).toBe('Target met');
    expect(met.priceCutNeeded).toBe(0);
    expect(met.remarks).toEqual([{ site: 'goibibo', kind: 'unknown_availability' }]);

    const [missing] = derivePricingIntelligenceRows(derivePricingComparison([rec({ final: undefined, couponName: ' X ' })]));
    expect(missing.remarks).toEqual([
      { site: 'housr', kind: 'missing_final' },
      { site: 'housr', kind: 'coupon', name: 'X' },
      { site: 'makemytrip', kind: 'missing_record' },
      { site: 'goibibo', kind: 'missing_record' }
    ]);
  });
});

describe('price gaps', () => {
  it('counts comparable properties and lists positive gaps, biggest first', () => {
    const summary = derivePriceGapSummary(derivePricingComparison(tonight), props);
    expect(summary.comparedProperties).toBe(3);
    expect(summary.aboveCount).toBe(2);
    expect(summary.excludedProperties).toBe(2);
    expect(summary.rows.map(r => [r.property, r.gap, r.competitorOTA])).toEqual([
      ['Housr Koramangala', 1000, 'makemytrip'],
      ['Housr Banjara', 150, 'makemytrip']
    ]);
    expect(summary.rows[0].gapPercent).toBeCloseTo(33.333, 2);
    expect(summary.rows[1].gapPercent).toBeCloseTo(5);
    expect(derivePriceGaps(derivePricingComparison(tonight), props)).toEqual(summary.rows);
  });

  it('excludes properties whose name+city is ambiguous or has no id', () => {
    const ambiguous = [...props, { id: 'P9', name: 'Housr Koramangala', city: 'Bengaluru' }];
    const summary = derivePriceGapSummary(derivePricingComparison(tonight), ambiguous);
    expect(summary.rows.map(r => r.property)).toEqual(['Housr Banjara']);
    const noId = props.map(p => (p.id === 'P2' ? { ...p, id: ' ' } : p));
    expect(derivePriceGapSummary(derivePricingComparison(tonight), noId).rows.map(r => r.property)).toEqual(['Housr Koramangala']);
  });

  it('uses each property\'s latest captured comparison', () => {
    const rows = derivePricingComparison([
      rec({ property: 'Housr Wakad', city: 'Pune', checkin: '2026-12-01', capturedAt: '2026-12-01 10:00:00', final: 5000 }),
      rec({ property: 'Housr Wakad', city: 'Pune', checkin: '2026-12-01', capturedAt: '2026-12-01 10:00:00', site: 'goibibo', final: 1000 }),
      rec({ property: 'Housr Wakad', city: 'Pune', capturedAt: '2026-12-08 10:00:00', final: 900 }),
      rec({ property: 'Housr Wakad', city: 'Pune', capturedAt: '2026-12-08 10:00:00', site: 'goibibo', final: 1000 })
    ]);
    expect(derivePriceGapSummary(rows, props)).toMatchObject({ aboveCount: 0, comparedProperties: 1 });
  });
});

describe('availability and overview metrics', () => {
  it('counts the latest property/site pairs and excludes unmatched rows', () => {
    expect(deriveAvailabilityCounts(tonight, props)).toEqual({ available: 10, soldOut: 2, unknown: 0, total: 12, excludedRecords: 0 });
    expect(deriveAvailabilityCounts(tonight, props.slice(0, 4))).toMatchObject({ total: 11, excludedRecords: 1 });
    const rows = deriveLatestAvailabilityRows(tonight, props);
    expect(rows).toHaveLength(12);
    expect(rows.find(r => r.propertyId === 'P1' && r.site === 'housr')?.record.final).toBe(2000);
  });

  it('derives overview metrics for the selected night', () => {
    const m = deriveOverviewMetrics(tonight, props);
    expect(m.totalProperties).toBe(5);
    expect(m.totalObservations).toBe(13);
    expect(m.averageListed).toBeCloseTo(42450 / 13);
    expect(m.averageFinal).toBeCloseTo(38150 / 12);
    expect(m.averagePropertyDiscount).toBe(100);
    expect(m.averageCouponAmount).toBe(150);
    expect(m.latestCapture).toBe(`${TODAY} 13:00:00`);
    expect(m.availability.total).toBe(12);
  });

  it('returns null aggregates without data', () => {
    const m = deriveOverviewMetrics([], []);
    expect(m).toMatchObject({ totalProperties: null, totalObservations: 0, averageListed: null, averageFinal: null, latestCapture: null });
  });

  it('detects incomplete pricing data', () => {
    expect(hasIncompletePricingData(tonight)).toBe(false);
    expect(hasIncompletePricingData(all)).toBe(true); // unknown availability last night
    expect(hasIncompletePricingData([rec({ final: undefined })])).toBe(true);
    expect(hasIncompletePricingData([rec({ city: ' ' })])).toBe(true);
  });
});

describe('chart helpers', () => {
  it('builds latest chart rows with available prices only', () => {
    const chart = deriveLatestChartRows(derivePricingComparison(tonight));
    expect(chart).toHaveLength(5);
    expect(chart.find(r => r.property === 'Housr Banjara')).toEqual({ property: 'Housr Banjara', housr: 3150, makemytrip: 3000, goibibo: null });
    expect(chart.find(r => r.property === 'Housr Vizag')).toEqual({ property: 'Housr Vizag', housr: null, makemytrip: 1500, goibibo: null });
  });

  it('builds a per-check-in trend for one property', () => {
    const trend = deriveTrendData(all, 'Housr Wakad', 'Pune');
    expect(trend.points).toEqual([
      { checkin: addDays(TODAY, -1), housr: 1900, makemytrip: 2000, goibibo: null },
      { checkin: TODAY, housr: 2000, makemytrip: 2200, goibibo: 2100 },
      { checkin: addDays(TODAY, 2), housr: 2100, makemytrip: 2300, goibibo: null }
    ]);
    expect(trend.observations).toEqual({ housr: 3, makemytrip: 3, goibibo: 1 });
    expect(deriveTrendData(all, 'Housr Wakad', 'Mumbai').points).toEqual([]);
    expect(deriveTrendData(all, 'Housr Wakad').points).toHaveLength(3);
  });
});
