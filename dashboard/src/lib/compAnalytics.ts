// Comp set analytics: Housr's price and rating compared with its competitive set.
// Pure functions (no React, no fetch) so every number on the Comp Sets page is tested.
//
// Comparison rules
// - Same stay night (check-in), same OTA (MakeMyTrip with MakeMyTrip, Goibibo with Goibibo).
// - The latest capture of that night per competitor / Housr is used.
// - Sold-out and missing competitors are left out of median, min, max and rank, and counted separately.
// - Price basis: "pretax" = price after visible discounts, before taxes (how the rate-shop tracker
//   and its floor/ceiling are defined); "final" = what the guest pays including taxes.

import type { PricingRecord } from '../types/pricing';
import type { ReviewSnapshot } from '../types/review';

export type CompSite = 'makemytrip' | 'goibibo';
export type PriceBasis = 'pretax' | 'final';
export const COMP_SITES: CompSite[] = ['makemytrip', 'goibibo'];
export const COMP_SITE_LABEL: Record<CompSite, string> = { makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' };
export const COMP_ROLES = ['Core', 'Direct product', 'Demand leader', 'Watch', 'Ceiling marker'] as const;
export type CompRole = typeof COMP_ROLES[number];

export interface Competitor {
  compId: string;
  compSetId: string;
  competitor: string;
  city: string;
  locality: string;
  product: string;
  role: string;
  baselineRating: number | null;
  baselineReviews: number | null;
  priceVsHousr: string;
  why: string;
  makemytripUrl: string;
  goibiboUrl: string;
  referenceUrl: string;
  isActive: boolean;
  notes: string;
}

export interface RateRule {
  compSetId: string;
  housrProperty: string;
  roomType: string;
  ytdArr: number | null;
  currentBar: number | null;
  floor: number | null;
  ceiling: number | null;
  targetIndex: number | null;
  maxChangeSlot: number | null;
  maxChangeDay: number | null;
  notes: string;
}

export interface CompPrice {
  capturedAt: string;
  runId: string;
  checkin: string;
  compId: string;
  compSetId: string;
  competitor: string;
  site: CompSite;
  listed: number | null;
  afterDiscount: number | null;
  taxes: number | null;
  final: number | null;
  soldOut: boolean;
  rating: number | null;
  ratingsCount: number | null;
  reviewsCount: number | null;
}

// ---------------------------------------------------------------------------
// Normalising API rows
// ---------------------------------------------------------------------------
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? x as Record<string, unknown> : {});
const str = (x: unknown) => (x === null || x === undefined ? '' : String(x)).trim();
export const numOrNull = (x: unknown): number | null => {
  if (x === null || x === undefined || x === '' || typeof x === 'boolean') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const bool = (x: unknown) => x === true || /^(true|yes|1)$/i.test(str(x));
const isSite = (x: unknown): x is CompSite => x === 'makemytrip' || x === 'goibibo';

export function normalizeCompSets(raw: unknown): { competitors: Competitor[]; rules: RateRule[] } {
  const r = obj(raw);
  const competitors = (Array.isArray(r.competitors) ? r.competitors : []).flatMap((x): Competitor[] => {
    const c = obj(x);
    if (!str(c.comp_id) || !str(c.competitor)) return [];
    return [{
      compId: str(c.comp_id), compSetId: str(c.comp_set_id).toUpperCase(), competitor: str(c.competitor),
      city: str(c.city), locality: str(c.locality), product: str(c.product), role: str(c.role) || 'Core',
      baselineRating: numOrNull(c.baseline_rating), baselineReviews: numOrNull(c.baseline_reviews),
      priceVsHousr: str(c.price_vs_housr), why: str(c.why),
      makemytripUrl: str(c.makemytrip_url), goibiboUrl: str(c.goibibo_url), referenceUrl: str(c.reference_url),
      isActive: c.is_active === undefined ? true : bool(c.is_active), notes: str(c.notes)
    }];
  });
  const rules = (Array.isArray(r.rules) ? r.rules : []).flatMap((x): RateRule[] => {
    const u = obj(x);
    if (!str(u.housr_property) || !str(u.comp_set_id)) return [];
    return [{
      compSetId: str(u.comp_set_id).toUpperCase(), housrProperty: str(u.housr_property), roomType: str(u.room_type),
      ytdArr: numOrNull(u.ytd_arr), currentBar: numOrNull(u.current_bar), floor: numOrNull(u.floor),
      ceiling: numOrNull(u.ceiling), targetIndex: numOrNull(u.target_index),
      maxChangeSlot: numOrNull(u.max_change_slot), maxChangeDay: numOrNull(u.max_change_day), notes: str(u.notes)
    }];
  });
  return { competitors, rules };
}

export function normalizeCompPrices(raw: unknown): CompPrice[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): CompPrice[] => {
    const r = obj(x);
    if (!isSite(r.site) || !str(r.comp_id) || !/^\d{4}-\d{2}-\d{2}$/.test(str(r.checkin))) return [];
    return [{
      capturedAt: str(r.captured_at), runId: str(r.run_id), checkin: str(r.checkin), compId: str(r.comp_id),
      compSetId: str(r.comp_set_id).toUpperCase(), competitor: str(r.competitor), site: r.site,
      listed: numOrNull(r.listed), afterDiscount: numOrNull(r.after_discount), taxes: numOrNull(r.taxes),
      final: numOrNull(r.final), soldOut: /^yes$/i.test(str(r.sold_out)),
      rating: numOrNull(r.rating), ratingsCount: numOrNull(r.ratings_count), reviewsCount: numOrNull(r.reviews_count)
    }];
  }).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

// ---------------------------------------------------------------------------
// Basic statistics
// ---------------------------------------------------------------------------
export function median(values: number[]): number | null {
  const v = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Price on the chosen basis. Pre-tax = after visible discounts; falls back to final − taxes. */
export function priceOn(p: { afterDiscount?: number | null; taxes?: number | null; final?: number | null }, basis: PriceBasis): number | null {
  const final = p.final ?? null;
  if (basis === 'final') return final;
  if (p.afterDiscount != null) return p.afterDiscount;
  if (final != null && p.taxes != null) return final - p.taxes;
  return null;
}

/** Parses "2026-12-10 13:05:00" (IST) or an ISO time to epoch ms. */
export function captureMs(value: string): number | null {
  if (!value) return null;
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(value);
  const ms = local ? Date.parse(`${local[1]}T${local[2].length === 5 ? local[2] + ':00' : local[2]}+05:30`) : Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

// ---------------------------------------------------------------------------
// One Housr property, one night, one OTA
// ---------------------------------------------------------------------------
export type EntryStatus = 'available' | 'sold_out' | 'no_data' | 'no_link';

export interface CompEntry {
  compId: string;
  competitor: string;
  role: string;
  locality: string;
  product: string;
  status: EntryStatus;
  price: number | null;
  final: number | null;
  /** Price after visible discounts, before tax (shown next to the compared price). */
  pretax: number | null;
  listed: number | null;
  capturedAt: string | null;
  /** Minutes between this capture and Housr's capture of the same night and OTA. */
  minutesFromHousr: number | null;
  rating: number | null;
  ratingsCount: number | null;
  ratingSource: 'live' | 'tracker' | null;
  /** Housr price minus this competitor's price (positive = Housr dearer). */
  gap: number | null;
  gapPct: number | null;
}

export interface HousrEntry {
  status: Exclude<EntryStatus, 'no_link'>;
  price: number | null;
  final: number | null;
  /** Before tax: what the rate rules' floor, ceiling and suggested price are set in. */
  pretax: number | null;
  capturedAt: string | null;
  rating: number | null;
  ratingsCount: number | null;
}

export interface CompSnapshot {
  rule: RateRule;
  site: CompSite;
  night: string;
  housr: HousrEntry;
  entries: CompEntry[];
  available: number;
  soldOut: number;
  missing: number;
  median: number | null;
  min: number | null;
  max: number | null;
  /** Housr price ÷ comp median (1.00 = same as the market). */
  index: number | null;
  gapToMedian: number | null;
  gapToMedianPct: number | null;
  /** 1 = cheapest among Housr + available competitors. */
  rank: number | null;
  rankOf: number;
  soldOutShare: number | null;
  medianRating: number | null;
  ratingGap: number | null;
  higherRated: number;
  action: SuggestedAction;
}

export interface SuggestedAction {
  code: 'raise_10' | 'raise_5' | 'cut_5' | 'below_floor' | 'above_ceiling' | 'hold' | 'no_data';
  label: string;
  detail: string;
  suggestedPrice: number | null;
}

/** Latest record per key (records must be sorted oldest → newest, or carry capturedAt). */
function latestBy<T extends { capturedAt: string }>(rows: T[], key: (r: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of rows) {
    const k = key(r);
    const prev = out.get(k);
    if (!prev || (prev.capturedAt || '') <= (r.capturedAt || '')) out.set(k, r);
  }
  return out;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Latest rating per competitor + OTA from captures (any night). */
export function latestCompRatings(prices: CompPrice[]): Map<string, CompPrice> {
  return latestBy(prices.filter(p => p.rating != null), p => `${p.compId}|${p.site}`);
}

const round = (v: number, d = 0) => { const f = 10 ** d; return Math.round(v * f) / f; };

/** The tracker's decision rules (Rate Rules sheet), using what the dashboard can see. */
export function suggestAction(input: {
  index: number | null; target: number | null; soldOut: number; price: number | null;
  floor: number | null; ceiling: number | null; maxChange: number | null;
  /** Housr is sold out for this night on this OTA (nothing left to price). */
  housrSoldOut?: boolean;
}): SuggestedAction {
  const { index, soldOut, price, floor, ceiling } = input;
  const target = input.target ?? 0.85;
  const step = (pct: number) => {
    if (price == null) return null;
    const capped = Math.min(pct, input.maxChange ?? pct);
    let next = price * (1 + capped);
    if (floor != null) next = Math.max(next, floor);
    if (ceiling != null) next = Math.min(next, ceiling);
    return round(next / 10) * 10;
  };
  if (price == null && input.housrSoldOut) return { code: 'no_data', label: 'Nothing to price: sold out', detail: 'Housr has no rooms left for this night on this OTA.', suggestedPrice: null };
  if (price == null) return { code: 'no_data', label: 'No Housr price', detail: 'Housr has no price for this night on this OTA.', suggestedPrice: null };
  if (floor != null && price < floor) return { code: 'below_floor', label: 'Below floor: escalate', detail: `Housr ₹${price} is below the floor of ₹${floor}.`, suggestedPrice: floor };
  if (ceiling != null && price > ceiling) return { code: 'above_ceiling', label: 'Above ceiling', detail: `Housr ₹${price} is above the peak ceiling of ₹${ceiling}; needs approval.`, suggestedPrice: ceiling };
  if (soldOut >= 2) return { code: 'raise_10', label: 'Raise 10% (compression)', detail: `${soldOut} competitors are sold out: demand is high.`, suggestedPrice: step(0.1) };
  if (index == null) return { code: 'no_data', label: 'No competitor prices', detail: 'No competitor has a price for this night on this OTA yet.', suggestedPrice: null };
  if (index < target - 0.1) return { code: 'raise_5', label: 'Raise 5% (below target)', detail: `Index ${index.toFixed(2)} is below the target ${target.toFixed(2)}.`, suggestedPrice: step(0.05) };
  if (index > target + 0.1) return { code: 'cut_5', label: 'Cut 5% if no pickup', detail: `Index ${index.toFixed(2)} is above the target ${target.toFixed(2)}. Cut only if rooms are not selling (check pickup).`, suggestedPrice: step(-0.05) };
  return { code: 'hold', label: 'Hold', detail: `Index ${index.toFixed(2)} is within ±0.10 of the target ${target.toFixed(2)}.`, suggestedPrice: price };
}

export interface SnapshotInput {
  rule: RateRule;
  competitors: Competitor[];
  compPrices: CompPrice[];
  housrRecords: PricingRecord[];
  housrRatings: ReviewSnapshot[];
  night: string;
  site: CompSite;
  basis: PriceBasis;
  /** Optional: precomputed latest ratings (speeds up many snapshots). */
  ratingIndex?: Map<string, CompPrice>;
}

export function compSnapshot(input: SnapshotInput): CompSnapshot {
  const { rule, night, site, basis } = input;
  const members = input.competitors.filter(c => c.isActive && c.compSetId === rule.compSetId);

  const housrRows = input.housrRecords.filter(r => r.site === site && r.checkin === night && sameName(r.property, rule.housrProperty));
  const housrLatest = housrRows.reduce<PricingRecord | null>((a, b) => (!a || (a.capturedAt || '') <= (b.capturedAt || '') ? b : a), null);
  const housrRating = input.housrRatings.find(s => s.site === site && sameName(s.property, rule.housrProperty));
  const housrSold = housrLatest?.soldOut === 'YES';
  const housrPrice = housrLatest && !housrSold ? priceOn(housrLatest, basis) : null;
  const housr: HousrEntry = {
    status: !housrLatest ? 'no_data' : housrSold ? 'sold_out' : housrPrice == null ? 'no_data' : 'available',
    price: housrPrice,
    final: housrLatest && !housrSold ? housrLatest.final ?? null : null,
    pretax: housrLatest && !housrSold ? priceOn(housrLatest, 'pretax') : null,
    capturedAt: housrLatest?.capturedAt ?? null,
    rating: housrRating?.rating ?? null,
    ratingsCount: housrRating?.ratings_count ?? null
  };
  const housrMs = housr.capturedAt ? captureMs(housr.capturedAt) : null;

  const nightPrices = latestBy(input.compPrices.filter(p => p.site === site && p.checkin === night), p => p.compId);
  const ratings = input.ratingIndex ?? latestCompRatings(input.compPrices);

  const entries: CompEntry[] = members.map((c) => {
    const hasLink = site === 'makemytrip' ? !!c.makemytripUrl : !!c.goibiboUrl;
    const cap = nightPrices.get(c.compId);
    const live = ratings.get(`${c.compId}|${site}`);
    const price = cap && !cap.soldOut ? priceOn(cap, basis) : null;
    const status: EntryStatus = cap ? (cap.soldOut ? 'sold_out' : price == null ? 'no_data' : 'available') : hasLink ? 'no_data' : 'no_link';
    const capMs = cap ? captureMs(cap.capturedAt) : null;
    const gap = price != null && housr.price != null ? housr.price - price : null;
    return {
      compId: c.compId, competitor: c.competitor, role: c.role, locality: c.locality, product: c.product,
      status, price, final: cap && !cap.soldOut ? cap.final : null, pretax: cap && !cap.soldOut ? priceOn(cap, 'pretax') : null, listed: cap?.listed ?? null,
      capturedAt: cap?.capturedAt ?? null,
      minutesFromHousr: capMs != null && housrMs != null ? Math.round(Math.abs(capMs - housrMs) / 60000) : null,
      rating: live?.rating ?? c.baselineRating, ratingsCount: live ? live.ratingsCount : c.baselineReviews,
      ratingSource: live ? 'live' : c.baselineRating != null ? 'tracker' : null,
      gap, gapPct: gap != null && price ? gap / price : null
    };
  });

  const prices = entries.filter(e => e.status === 'available' && e.price != null).map(e => e.price as number);
  const med = median(prices);
  const soldOut = entries.filter(e => e.status === 'sold_out').length;
  const index = housr.price != null && med ? housr.price / med : null;
  const pool = housr.price != null ? [...prices, housr.price].sort((a, b) => a - b) : [];
  const rank = housr.price != null ? pool.indexOf(housr.price) + 1 : null;
  const seen = entries.filter(e => e.status === 'available' || e.status === 'sold_out').length;
  const compRatings = entries.map(e => e.rating).filter((v): v is number => v != null);
  const medRating = median(compRatings);

  return {
    rule, site, night, housr, entries,
    available: prices.length, soldOut, missing: entries.length - seen,
    median: med, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null,
    index, gapToMedian: housr.price != null && med != null ? housr.price - med : null,
    gapToMedianPct: index != null ? index - 1 : null,
    rank, rankOf: pool.length,
    soldOutShare: seen ? soldOut / seen : null,
    medianRating: medRating,
    ratingGap: housr.rating != null && medRating != null ? housr.rating - medRating : null,
    higherRated: housr.rating != null ? compRatings.filter(r => r > housr.rating!).length : 0,
    // The index can be on either basis, but floor, ceiling and the suggested price are always before
    // tax: that is how the rate rules are set and how the price is entered on the OTA.
    action: suggestAction({
      index, target: rule.targetIndex, soldOut, price: housr.pretax,
      floor: rule.floor, ceiling: rule.ceiling,
      maxChange: rule.maxChangeSlot, housrSoldOut: housr.status === 'sold_out'
    })
  };
}

/** Why a comp set has no Housr-vs-market index for a night (null when it has one). */
export type NoIndexReason =
  | 'not_in_master'     // the rule names a Housr property that is not in Property_Master
  | 'all_sold_out'      // Housr and every competitor are sold out
  | 'housr_sold_out'    // Housr is sold out
  | 'housr_not_read'    // Housr has no capture for this night on this OTA yet
  | 'comps_sold_out'    // Housr has a price, every competitor is sold out
  | 'no_comp_prices';   // Housr has a price, no competitor price captured yet

/**
 * @param trackedProperties Property_Master names; pass null while they are loading so a
 *   property is never reported as missing from a list that has not arrived.
 */
export function noIndexReason(s: CompSnapshot, trackedProperties: string[] | null): NoIndexReason | null {
  if (s.index != null) return null;
  const inMaster = !trackedProperties || trackedProperties.some(n => sameName(n, s.rule.housrProperty));
  if (!inMaster && s.housr.capturedAt == null) return 'not_in_master';
  const compsAllSoldOut = s.entries.length > 0 && s.soldOut === s.entries.length;
  if (s.housr.status === 'sold_out') return compsAllSoldOut ? 'all_sold_out' : 'housr_sold_out';
  if (s.housr.price == null) return 'housr_not_read';
  return compsAllSoldOut ? 'comps_sold_out' : 'no_comp_prices';
}

// ---------------------------------------------------------------------------
// Over a range of nights
// ---------------------------------------------------------------------------
export interface TrendPoint {
  night: string;
  housr: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  index: number | null;
  soldOutShare: number | null;
  rank: number | null;
  rankOf: number;
}

export function nightsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const start = Date.parse(`${from}T00:00:00Z`); const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return out;
  for (let t = start; t <= end && out.length < 400; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function compTrend(input: Omit<SnapshotInput, 'night'>, nights: string[]): TrendPoint[] {
  const ratingIndex = input.ratingIndex ?? latestCompRatings(input.compPrices);
  return nights.map((night) => {
    const s = compSnapshot({ ...input, night, ratingIndex });
    return { night, housr: s.housr.price, median: s.median, min: s.min, max: s.max, index: s.index, soldOutShare: s.soldOutShare, rank: s.rank, rankOf: s.rankOf };
  });
}

export interface RankShare { nights: number; cheapest: number; middle: number; dearest: number }

/** How often Housr was the cheapest / in the middle / the most expensive (nights with a comparison). */
export function rankShare(points: TrendPoint[]): RankShare {
  const out: RankShare = { nights: 0, cheapest: 0, middle: 0, dearest: 0 };
  for (const p of points) {
    if (p.rank == null || p.rankOf < 2) continue;
    out.nights++;
    if (p.rank === 1) out.cheapest++;
    else if (p.rank === p.rankOf) out.dearest++;
    else out.middle++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alerts for one night
// ---------------------------------------------------------------------------
export interface CompAlert {
  level: 'high' | 'medium' | 'info';
  property: string;
  site: CompSite;
  message: string;
}

/** Competitor price moves of at least `threshold` between its two latest captures of the same night. */
export function priceMoves(prices: CompPrice[], night: string, site: CompSite, basis: PriceBasis, threshold = 0.2) {
  const byComp = new Map<string, CompPrice[]>();
  for (const p of prices) if (p.checkin === night && p.site === site && !p.soldOut) {
    const list = byComp.get(p.compId) ?? []; list.push(p); byComp.set(p.compId, list);
  }
  const out: Array<{ compId: string; competitor: string; from: number; to: number; change: number }> = [];
  for (const [compId, list] of byComp) {
    if (list.length < 2) continue;
    const sorted = list.slice().sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    const a = priceOn(sorted[sorted.length - 2], basis); const b = priceOn(sorted[sorted.length - 1], basis);
    if (a == null || b == null || a === 0) continue;
    const change = (b - a) / a;
    if (Math.abs(change) >= threshold) out.push({ compId, competitor: sorted[sorted.length - 1].competitor, from: a, to: b, change });
  }
  return out;
}

export function compAlerts(snapshots: CompSnapshot[], prices: CompPrice[], basis: PriceBasis): CompAlert[] {
  const alerts: CompAlert[] = [];
  for (const s of snapshots) {
    const p = s.rule.housrProperty;
    const target = s.rule.targetIndex ?? 0.85;
    if (s.action.code === 'below_floor') alerts.push({ level: 'high', property: p, site: s.site, message: s.action.detail });
    if (s.action.code === 'above_ceiling') alerts.push({ level: 'high', property: p, site: s.site, message: s.action.detail });
    if (s.soldOut >= 2 && s.housr.status === 'available') {
      alerts.push({ level: 'high', property: p, site: s.site, message: `${s.soldOut} of ${s.entries.length} competitors sold out while Housr is still available: room to raise the price.` });
    }
    if (s.index != null && s.index > target + 0.1) {
      alerts.push({ level: 'medium', property: p, site: s.site, message: `Housr is ${Math.round((s.index - 1) * 100)}% ${s.index >= 1 ? 'above' : 'below'} the competitor median (index ${s.index.toFixed(2)}, target ${target.toFixed(2)}).` });
    }
    if (s.rank != null && s.rankOf >= 3 && s.rank === s.rankOf) {
      alerts.push({ level: 'medium', property: p, site: s.site, message: `Housr is the most expensive of ${s.rankOf} tonight${s.min != null && s.housr.price != null ? ` (₹${Math.round(s.housr.price - s.min)} above the cheapest)` : ''}.` });
    }
    if (s.ratingGap != null && s.ratingGap <= -0.3) {
      alerts.push({ level: 'info', property: p, site: s.site, message: `Housr is rated ${Math.abs(s.ratingGap).toFixed(1)}★ below the competitor median; ${s.higherRated} competitor(s) rated higher.` });
    }
    for (const m of priceMoves(prices.filter(x => x.compSetId === s.rule.compSetId), s.night, s.site, basis)) {
      alerts.push({ level: 'info', property: p, site: s.site, message: `${m.competitor} ${m.change < 0 ? 'dropped' : 'raised'} its price ${Math.round(Math.abs(m.change) * 100)}% (₹${Math.round(m.from)} → ₹${Math.round(m.to)}).` });
    }
  }
  const order = { high: 0, medium: 1, info: 2 } as const;
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}

/** Competitors that cannot be collected yet (no link on either OTA). */
export function missingLinks(competitors: Competitor[]): Competitor[] {
  return competitors.filter(c => c.isActive && !c.makemytripUrl && !c.goibiboUrl);
}

/** Search page to find a competitor's listing (opens in a new tab; the user copies the hotel link). */
export function findListingUrl(c: Pick<Competitor, 'competitor' | 'city'>, site: CompSite): string {
  const domain = site === 'makemytrip' ? 'makemytrip.com' : 'goibibo.com';
  return `https://www.google.com/search?q=${encodeURIComponent(`${c.competitor} ${c.city} site:${domain}`)}`;
}

const OTA_HOST: Record<CompSite, RegExp> = { makemytrip: /(^|\.)makemytrip\.com$/i, goibibo: /(^|\.)goibibo\.com$/i };

/** Mirrors the server check so the user sees the problem before saving. */
export function otaLinkProblem(value: string, site: CompSite): string | null {
  const v = value.trim();
  if (!v) return null;
  let u: URL;
  try { u = new URL(v); } catch { return 'Not a valid link'; }
  if (u.protocol !== 'https:') return 'Must start with https://';
  if (!OTA_HOST[site].test(u.hostname)) return `Must be a ${site === 'makemytrip' ? 'makemytrip.com' : 'goibibo.com'} hotel page`;
  return null;
}
