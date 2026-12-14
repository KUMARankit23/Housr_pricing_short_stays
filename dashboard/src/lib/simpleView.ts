/**
 * Small helpers for the three simple tabs (Prices, Competitors, Reviews).
 * One night at a time; the newest saved price wins; "cheapest" ignores sold-out and missing prices.
 */
import type { PricingRecord } from '../types/pricing';
import type { CompPrice } from './compAnalytics';
import { captureMs } from './compAnalytics';
import { addDays, checkinDay } from './stayDate';
import { fmtInt, formatINR } from './format';

/**
 * One price box. A sold-out cell says where and when it was seen (`site`, `at`), so it can be
 * checked; `estimated` = not read on this site, taken from MakeMyTrip. A range is Goibibo
 * estimated from MakeMyTrip (see siteEstimate.ts).
 */
export type PriceCell =
  | { kind: 'price'; amount: number }
  | { kind: 'sold_out'; site?: string; at?: string; estimated?: boolean }
  | { kind: 'range'; low: number; high: number; from: number; basis: 'hotel' | 'all' | 'default' }
  | { kind: 'not_listed' }
  | { kind: 'none' };

/** "₹1,785", "≈ ₹1,760–2,450", "Sold out", "Not listed" or "—". */
export const cellText = (c: PriceCell) =>
  c.kind === 'price' ? formatINR(c.amount)
    : c.kind === 'range' ? `≈ ${formatINR(c.low)}–${fmtInt(c.high)}`
      : c.kind === 'sold_out' ? 'Sold out'
        : c.kind === 'not_listed' ? 'Not listed' : '—';

const NONE: PriceCell = { kind: 'none' };
const NOT_LISTED: PriceCell = { kind: 'not_listed' };

/**
 * A cell with nothing to show, for a hotel that has no page on that site at all (no link in the
 * property list or comp set), says "Not listed" instead of a bare dash: the collector never loads
 * a site without a link, so there will never be a reading. `known` = the hotel's links are loaded.
 */
export const listedOr = (cell: PriceCell, url: string | null | undefined, known = true): PriceCell =>
  cell.kind === 'none' && known && !(url && url.trim()) ? NOT_LISTED : cell;

/**
 * Our own website is the source of truth for our rooms: when it is sold out for the night, our
 * MakeMyTrip and Goibibo boxes say sold out too ("per our site"), whatever those sites still show.
 * A site we are not listed on stays "Not listed".
 */
export const soldOutLikeWebsite = (cell: PriceCell, website: PriceCell): PriceCell =>
  website.kind !== 'sold_out' || cell.kind === 'sold_out' || cell.kind === 'not_listed'
    ? cell
    : { kind: 'sold_out', site: 'housr', ...(website.at ? { at: website.at } : {}), estimated: true };

const newer = (a: string, b: string) => (captureMs(a) ?? 0) > (captureMs(b) ?? 0);

/** What one saved row says about the night: a price, sold out, or nothing usable. */
export function cellOf(row: { final?: number | null; soldOut: boolean | string; site?: string; capturedAt?: string } | undefined): PriceCell {
  if (!row) return NONE;
  if (row.soldOut === true || row.soldOut === 'YES') {
    return row.site || row.capturedAt ? { kind: 'sold_out', ...(row.site ? { site: row.site } : {}), ...(row.capturedAt ? { at: row.capturedAt } : {}) } : { kind: 'sold_out' };
  }
  return typeof row.final === 'number' && Number.isFinite(row.final) && row.final > 0 ? { kind: 'price', amount: row.final } : NONE;
}

/** Newest Housr-property row per "property|site" for one check-in night. */
export function latestPropertyRows(records: PricingRecord[], night: string): Map<string, PricingRecord> {
  const out = new Map<string, PricingRecord>();
  for (const r of records) {
    if (checkinDay(r.checkin) !== night) continue;
    const key = `${r.property.trim().toLowerCase()}|${r.site}`;
    const cur = out.get(key);
    if (!cur || newer(r.capturedAt, cur.capturedAt)) out.set(key, r);
  }
  return out;
}

/** Newest competitor row per "compId|site" for one check-in night. */
export function latestCompRows(prices: CompPrice[], night: string): Map<string, CompPrice> {
  const out = new Map<string, CompPrice>();
  for (const p of prices) {
    if (checkinDay(p.checkin) !== night) continue;
    const key = `${p.compId}|${p.site}`;
    const cur = out.get(key);
    if (!cur || newer(p.capturedAt, cur.capturedAt)) out.set(key, p);
  }
  return out;
}

/**
 * The last reading before `night` per "compId|site" (at most `maxDays` nights back). Competitors
 * are read in rotation, so a night without a reading shows this one, marked with its night.
 */
export function lastKnownCompRows(prices: CompPrice[], night: string, maxDays = 7): Map<string, CompPrice> {
  const out = new Map<string, CompPrice>();
  const oldest = addDays(night, -maxDays);
  for (const p of prices) {
    const day = checkinDay(p.checkin);
    if (!day || day >= night || day < oldest) continue;
    const key = `${p.compId}|${p.site}`;
    const cur = out.get(key);
    const curDay = (cur && checkinDay(cur.checkin)) || '';
    if (!cur || day > curDay || (day === curDay && newer(p.capturedAt, cur.capturedAt))) out.set(key, p);
  }
  return out;
}

/** The lowest price among the cells (null when none has a price). */
export function cheapestOf(cells: PriceCell[]): number | null {
  const amounts = cells.flatMap(c => (c.kind === 'price' ? [c.amount] : []));
  return amounts.length ? Math.min(...amounts) : null;
}

/** The chosen night and the 6 nights before it, newest first. */
export function lastNights(night: string, count = 7): string[] {
  return Array.from({ length: count }, (_, i) => addDays(night, -i));
}

/** The newest point on or before `day` (for things saved per day, such as guest stars). */
export function asOfDay<T extends { day: string; capturedAt: string }>(points: T[], day: string): T | undefined {
  let best: T | undefined;
  for (const p of points) {
    if (p.day > day) continue;
    if (!best || p.day > best.day || (p.day === best.day && newer(p.capturedAt, best.capturedAt))) best = p;
  }
  return best;
}
