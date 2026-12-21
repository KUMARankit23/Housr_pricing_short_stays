/**
 * The Forecast page: the prices already on sale for the coming nights, side by side.
 * Only real readings are shown (nothing is estimated or predicted); the newest one wins.
 */
import type { PricingRecord } from '../types/pricing';
import { addDays } from './stayDate';
import { cellOf, cheapestOf, latestPropertyRows, type PriceCell } from './simpleView';

export const FORECAST_NIGHTS = 10;
export const FORECAST_SITES = [
  { id: 'housr', label: 'Our site' },
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;
export type ForecastSite = typeof FORECAST_SITES[number]['id'];

/** One night on one site. `at` = when it was read (null = never read for that night). */
export interface ForecastCell { night: string; cell: PriceCell; at: string | null; cheapest: boolean }

/** The nights after `today`, soonest first. */
export const forecastNights = (today: string, count = FORECAST_NIGHTS): string[] =>
  Array.from({ length: count }, (_, i) => addDays(today, i + 1));

/** Builds `(property, site) => one cell per night`; "cheapest" needs a price on at least two sites that night. */
export function forecastCells(records: PricingRecord[], nights: string[]) {
  const byNight = nights.map(night => ({ night, latest: latestPropertyRows(records, night) }));
  return (property: string, site: ForecastSite): ForecastCell[] => {
    const key = property.trim().toLowerCase();
    return byNight.map(({ night, latest }) => {
      const row = latest.get(`${key}|${site}`);
      const cell = cellOf(row);
      const all = FORECAST_SITES.map(s => cellOf(latest.get(`${key}|${s.id}`)));
      const cheapest = all.filter(c => c.kind === 'price').length > 1 ? cheapestOf(all) : null;
      return { night, cell, at: row?.capturedAt ?? null, cheapest: cell.kind === 'price' && cell.amount === cheapest };
    });
  };
}
