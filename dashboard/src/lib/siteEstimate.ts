/**
 * Goibibo shown as a range from MakeMyTrip when it was not read for the night.
 *
 * MakeMyTrip and Goibibo are one company. In our readings (3–12 Dec 2026) they sold out together
 * on 98–100% of nights, and Goibibo's price was 0.88–1.23× MakeMyTrip's on 80% of nights
 * (59 nights with a price on both). So the extension reads our Goibibo pages once a week per
 * property and competitors on MakeMyTrip only; on the other nights the dashboard shows:
 *   - "Sold out" per MakeMyTrip when MakeMyTrip is sold out, with a link to check it;
 *   - "≈ ₹low–high": tonight's MakeMyTrip price × the hotel's usual Goibibo/MakeMyTrip gap
 *     (10th–90th percentile of its paired readings in the last 30 nights; with fewer than
 *     4 pairs, the gap across all hotels; with fewer than 4 overall, the 3–12 Dec figures).
 * An estimate is never "cheapest" and never enters any analysis: only real readings do.
 */
import type { PriceCell } from './simpleView';
import { captureMs } from './compAnalytics';
import { addDays, checkinDay } from './stayDate';
import type { Property } from '../types/property';

export interface RatioRange { low: number; high: number; n: number; basis: 'hotel' | 'all' | 'default' }

export const DEFAULT_GI_RANGE: RatioRange = { low: 0.88, high: 1.23, n: 0, basis: 'default' };
export const MIN_PAIRS = 4;
export const RATIO_DAYS = 30;
/** Pairs further apart than this are a different room or a bad reading, not the usual gap. */
const SANE = { min: 0.5, max: 2 };

export interface Reading {
  key: string;
  checkin: string;
  site: string;
  final?: number | null;
  soldOut: boolean | string;
  capturedAt: string;
}

export interface GoibiboRanges { byKey: Map<string, RatioRange>; all: RatioRange }

const isSoldOut = (v: boolean | string) => v === true || v === 'YES';
const pct = (sorted: number[], p: number) => sorted[Math.round(p * (sorted.length - 1))];
const rangeOf = (ratios: number[], basis: RatioRange['basis']): RatioRange => {
  const s = [...ratios].sort((a, b) => a - b);
  return { low: pct(s, 0.1), high: pct(s, 0.9), n: s.length, basis };
};

/** The usual Goibibo ÷ MakeMyTrip gap per hotel (by `key`) and across all, up to `night`. */
export function goibiboRanges(readings: Reading[], night: string, days = RATIO_DAYS): GoibiboRanges {
  const oldest = addDays(night, -days);
  const latest = new Map<string, { price: number; at: number }>();
  for (const r of readings) {
    const day = checkinDay(r.checkin);
    if (!day || day < oldest || day > night || (r.site !== 'makemytrip' && r.site !== 'goibibo')) continue;
    if (isSoldOut(r.soldOut) || typeof r.final !== 'number' || !(r.final > 0)) continue;
    const k = `${r.key}|${day}|${r.site}`;
    const at = captureMs(r.capturedAt) ?? 0;
    const cur = latest.get(k);
    if (!cur || at > cur.at) latest.set(k, { price: r.final, at });
  }
  const perKey = new Map<string, number[]>();
  const all: number[] = [];
  for (const [k, gi] of latest) {
    if (!k.endsWith('|goibibo')) continue;
    const base = k.slice(0, -'|goibibo'.length);
    const mmt = latest.get(`${base}|makemytrip`);
    if (!mmt) continue;
    const ratio = gi.price / mmt.price;
    if (ratio < SANE.min || ratio > SANE.max) continue;
    const key = base.slice(0, base.lastIndexOf('|'));
    perKey.set(key, [...(perKey.get(key) ?? []), ratio]);
    all.push(ratio);
  }
  const byKey = new Map<string, RatioRange>();
  for (const [k, r] of perKey) if (r.length >= MIN_PAIRS) byKey.set(k, rangeOf(r, 'hotel'));
  return { byKey, all: all.length >= MIN_PAIRS ? rangeOf(all, 'all') : DEFAULT_GI_RANGE };
}

/** The gap to use for one hotel: its own, else across all hotels. */
export const rangeFor = (ranges: GoibiboRanges, key: string): RatioRange => ranges.byKey.get(key) ?? ranges.all;

const round10 = (n: number) => Math.round(n / 10) * 10;

/** The Goibibo cell to show: the real reading if there is one, else an estimate from MakeMyTrip. */
export function goibiboOrEstimate(gi: PriceCell, mmt: PriceCell, range: RatioRange): PriceCell {
  if (gi.kind !== 'none') return gi;
  if (mmt.kind === 'sold_out') return { kind: 'sold_out', site: 'makemytrip', at: mmt.at, estimated: true };
  if (mmt.kind === 'price') {
    const low = round10(mmt.amount * range.low);
    const high = Math.max(low, round10(mmt.amount * range.high));
    return { kind: 'range', low, high, from: mmt.amount, basis: range.basis };
  }
  return gi;
}

/** The page for one night, so a reading can be checked by hand (same formats as the extension). */
export function datedUrl(site: string, url: string | null | undefined, night: string): string | null {
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const out = addDays(night, 1);
  const [y, m, d] = night.split('-');
  const [y2, m2, d2] = out.split('-');
  if (site === 'makemytrip') {
    u.searchParams.set('checkin', `${m}${d}${y}`);
    u.searchParams.set('checkout', `${m2}${d2}${y2}`);
  } else if (site === 'goibibo') {
    u.searchParams.set('checkin', `${y}${m}${d}`);
    u.searchParams.set('checkout', `${y2}${m2}${d2}`);
    if (!u.searchParams.has('roomString')) u.searchParams.set('roomString', '1-2-0');
  } else {
    u.searchParams.set('checkin', night);
    u.searchParams.set('checkout', out);
  }
  return u.toString();
}

/** Our property's page on a site (for the "check it" link). */
export const propertyUrl = (p: Property | undefined, site: string) =>
  !p ? null : site === 'makemytrip' ? p.mmtUrl : site === 'goibibo' ? p.goibiboUrl : p.housrUrl;

/** Where a cell's link goes: the page the sold-out was seen on, for this night. */
export const cellLink = (cell: PriceCell, column: string, p: Property | undefined, night: string) =>
  cell.kind === 'sold_out' ? datedUrl(cell.site ?? column, propertyUrl(p, cell.site ?? column), night) : null;
