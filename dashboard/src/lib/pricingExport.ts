// Shared column sets and calculations for the pricing "Download CSV" exports.
// Escaping, BOM and IST dates are handled by lib/csv.ts; this file only decides what goes in each column.
import type { PricingRecord } from '../types/pricing';
import { availabilityOf, derivePricingComparison, type OTA, type PricingComparisonRow } from './metrics';
import { istDateTime, type CsvColumn } from './csv';
import { bucketLabel, bucketStart, type Granularity } from './periods';
import { checkinDay } from './stayDate';

export const OTA_NAMES: Record<OTA, string> = { housr: 'Housr', makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' };
export const COMPETITORS = ['makemytrip', 'goibibo'] as const;

export const AVAILABILITY_TEXT = { available: 'Available', sold_out: 'Sold out', unknown: 'Unknown' } as const;

/** File-name part for the shared stay-date selection: the night, or "<from>_to_<to>". */
export function stayFilePart(stay: { mode: 'night' | 'range'; night: string; from: string; to: string }): string {
  return stay.mode === 'night' ? stay.night : `${stay.from}_to_${stay.to}`;
}

/** Available final price for one site in a comparison row, otherwise null (sold out / unknown / missing). */
export function availableFinal(row: PricingComparisonRow, site: OTA): number | null {
  const record = row.records[site];
  if (!record || availabilityOf(record) !== 'available') return null;
  return typeof record.final === 'number' && Number.isFinite(record.final) && record.final > 0 ? record.final : null;
}

/** Lowest available competitor (MakeMyTrip / Goibibo) final for a comparison row. */
export function lowestCompetitor(row: PricingComparisonRow): { site: (typeof COMPETITORS)[number]; price: number } | null {
  let best: { site: (typeof COMPETITORS)[number]; price: number } | null = null;
  for (const site of COMPETITORS) {
    const price = availableFinal(row, site);
    if (price !== null && (!best || price < best.price)) best = { site, price };
  }
  return best;
}

const num = (value: number | undefined | null) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Every field of a raw captured pricing row. */
export const RAW_RECORD_COLUMNS: CsvColumn<PricingRecord>[] = [
  { header: 'Captured at (IST)', value: r => istDateTime(r.capturedAt) },
  { header: 'Check-in', value: r => checkinDay(r.checkin) ?? r.checkin },
  { header: 'Check-out', value: r => checkinDay(r.checkout) ?? r.checkout },
  { header: 'Property', value: r => r.property },
  { header: 'City', value: r => r.city },
  { header: 'Site', value: r => OTA_NAMES[r.site] ?? r.site },
  { header: 'Plan', value: r => r.plan },
  { header: 'Listed', value: r => num(r.listed) },
  { header: 'Property discount', value: r => num(r.propertyDiscount) },
  { header: 'After discount', value: r => num(r.afterDiscount) },
  { header: 'Coupon name', value: r => r.couponName },
  { header: 'Coupon amount', value: r => num(r.couponAmount) },
  { header: 'Taxes', value: r => num(r.taxes) },
  { header: 'Final', value: r => num(r.final) },
  { header: 'Computed total', value: r => num(r.computedTotal) },
  { header: 'Mismatch', value: r => r.mismatch },
  { header: 'Sold out', value: r => r.soldOut },
  { header: 'Logged in', value: r => r.loggedIn }
];

// ---------------------------------------------------------------------------
// Pricing analytics by period (bucketed by check-in date)
// ---------------------------------------------------------------------------

export interface PeriodAnalyticsRow {
  periodStart: string;
  periodLabel: string;
  city: string;
  propertiesPriced: number;
  avgHousrFinal: number | null;
  avgLowestOtaFinal: number | null;
  avgGapPct: number | null;
  housrCheapest: number;
  comparable: number;
  soldOutListings: number;
  totalListings: number;
}

/** 'all' = every city combined (city column "All"), 'each' = one row per city, otherwise that city only. */
export type PeriodCityChoice = 'all' | 'each' | string;

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/**
 * One row per bucket (and per city when requested). The unit is a property-night: the latest
 * capture per property, city, check-in and site (derivePricingComparison).
 * - Properties priced: distinct properties with at least one available final price in the bucket.
 * - Avg Housr final / Avg lowest OTA final / Avg gap %: over comparable property-nights only
 *   (available Housr final AND an available MakeMyTrip or Goibibo final), so they are like-for-like.
 *   Gap % = (Housr final − lowest OTA final) ÷ lowest OTA final × 100.
 * - Housr cheapest: comparable property-nights where Housr final ≤ lowest OTA final.
 * - Sold-out / total listings: latest property-night-site records captured, and how many were sold out.
 */
export function derivePeriodAnalytics(records: PricingRecord[], city: PeriodCityChoice, granularity: Granularity): PeriodAnalyticsRow[] {
  const scoped = city === 'all' || city === 'each' ? records : records.filter(r => r.city === city);
  const groups = new Map<string, { start: string; city: string; rows: PricingComparisonRow[] }>();
  for (const row of derivePricingComparison(scoped)) {
    const day = checkinDay(row.checkin);
    if (!day) continue;
    const start = bucketStart(day, granularity);
    const cityLabel = city === 'all' ? 'All' : row.city;
    const key = `${start}|${cityLabel}`;
    let group = groups.get(key);
    if (!group) {
      group = { start, city: cityLabel, rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }

  return [...groups.values()]
    .sort((a, b) => a.start.localeCompare(b.start) || a.city.localeCompare(b.city))
    .map(({ start, city: cityLabel, rows }) => {
      const priced = new Set<string>();
      const housr: number[] = [];
      const lows: number[] = [];
      const gaps: number[] = [];
      let cheapest = 0;
      let soldOut = 0;
      let total = 0;
      for (const row of rows) {
        const h = availableFinal(row, 'housr');
        const low = lowestCompetitor(row);
        if (h !== null || low !== null) priced.add(JSON.stringify([row.property, row.city]));
        if (h !== null && low !== null) {
          housr.push(h);
          lows.push(low.price);
          gaps.push((h - low.price) / low.price * 100);
          if (h <= low.price) cheapest += 1;
        }
        for (const record of Object.values(row.records)) {
          if (!record) continue;
          total += 1;
          if (availabilityOf(record) === 'sold_out') soldOut += 1;
        }
      }
      return {
        periodStart: start,
        periodLabel: bucketLabel(start, granularity),
        city: cityLabel,
        propertiesPriced: priced.size,
        avgHousrFinal: avg(housr),
        avgLowestOtaFinal: avg(lows),
        avgGapPct: avg(gaps),
        housrCheapest: cheapest,
        comparable: gaps.length,
        soldOutListings: soldOut,
        totalListings: total
      };
    });
}

export const PERIOD_COLUMNS: CsvColumn<PeriodAnalyticsRow>[] = [
  { header: 'Period start', value: r => r.periodStart },
  { header: 'Period label', value: r => r.periodLabel },
  { header: 'City', value: r => r.city },
  { header: 'Properties priced', value: r => r.propertiesPriced },
  { header: 'Avg Housr final (comparable)', value: r => r.avgHousrFinal },
  { header: 'Avg lowest OTA final (comparable)', value: r => r.avgLowestOtaFinal },
  { header: 'Avg gap %', value: r => r.avgGapPct },
  { header: 'Housr cheapest count', value: r => r.housrCheapest },
  { header: 'Comparable count', value: r => r.comparable },
  { header: 'Sold-out listings', value: r => r.soldOutListings },
  { header: 'Total listings', value: r => r.totalListings }
];
