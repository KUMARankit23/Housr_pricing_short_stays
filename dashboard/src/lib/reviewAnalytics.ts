// Ratings & reviews analytics: pure functions, unit-tested in reviewAnalytics.test.ts.
import { bucketStart, bucketsBetween, bucketLabel, istDay, previousPeriod, type Granularity } from './periods';

export type ReviewSite = 'makemytrip' | 'goibibo';
export type DateBasis = 'stay' | 'seen';
export const SITE_LABEL: Record<ReviewSite, string> = { makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' };

export interface ReviewLogRow {
  id: string;
  property: string;
  city: string;
  site: ReviewSite;
  rating: number;
  title: string;
  text: string;
  author: string;
  traveller: string;
  stayLabel: string;
  stayDate: string;          // YYYY-MM-DD ('' when unknown)
  stayPrecision: 'day' | 'month' | '';
  firstSeen: string;         // ISO
  lastSeen: string;
}

export interface RatingPoint {
  capturedAt: string;        // ISO
  day: string;               // YYYY-MM-DD India time
  property: string;
  city: string;
  site: ReviewSite;
  rating: number | null;
  ratingsCount: number | null;
  reviewsCount: number | null;
}

export interface ReviewFilters {
  from: string;
  to: string;
  site: ReviewSite | 'all';
  city: string | 'all';
  property: string | 'all';
  basis: DateBasis;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const isSite = (v: unknown): v is ReviewSite => v === 'makemytrip' || v === 'goibibo';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function normalizeLog(raw: unknown[]): ReviewLogRow[] {
  return raw.flatMap((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    if (!isSite(r.site) || typeof r.property !== 'string') return [];
    const precision = r.stay_precision === 'day' || r.stay_precision === 'month' ? r.stay_precision : '';
    return [{
      id: String(r.review_id ?? ''),
      property: r.property,
      city: String(r.city ?? ''),
      site: r.site,
      rating: num(r.rating) ?? 0,
      title: String(r.title ?? ''),
      text: String(r.text ?? ''),
      author: String(r.author ?? ''),
      traveller: String(r.traveller ?? ''),
      stayLabel: String(r.stay_label ?? ''),
      stayDate: /^\d{4}-\d{2}-\d{2}$/.test(String(r.stay_date ?? '')) ? String(r.stay_date) : '',
      stayPrecision: precision,
      firstSeen: String(r.first_seen ?? ''),
      lastSeen: String(r.last_seen ?? '')
    }];
  });
}

export function normalizeHistory(raw: unknown[]): RatingPoint[] {
  return raw.flatMap((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    if (!isSite(r.site) || typeof r.property !== 'string') return [];
    const day = istDay(String(r.captured_at ?? ''));
    if (!day) return [];
    return [{
      capturedAt: String(r.captured_at),
      day,
      property: r.property,
      city: String(r.city ?? ''),
      site: r.site,
      rating: num(r.rating),
      ratingsCount: num(r.ratings_count),
      reviewsCount: num(r.reviews_count)
    }];
  }).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

/** The calendar day a review is counted on: stay date (falls back to first seen) or first seen. */
export function reviewDay(r: ReviewLogRow, basis: DateBasis): string | null {
  if (basis === 'stay' && r.stayDate) return r.stayDate;
  return istDay(r.firstSeen);
}

const inScope = (row: { property: string; city: string; site: ReviewSite }, f: Pick<ReviewFilters, 'site' | 'city' | 'property'>) =>
  (f.site === 'all' || row.site === f.site)
  && (f.city === 'all' || same(row.city, f.city))
  && (f.property === 'all' || same(row.property, f.property));

export function filterReviews(rows: ReviewLogRow[], f: ReviewFilters): ReviewLogRow[] {
  return rows.filter((r) => {
    if (!inScope(r, f)) return false;
    const d = reviewDay(r, f.basis);
    return d !== null && d >= f.from && d <= f.to;
  });
}

export interface StarStats { count: number; avg: number | null; positive: number; negative: number; byStar: Record<1 | 2 | 3 | 4 | 5, number> }

export function starStats(rows: ReviewLogRow[]): StarStats {
  const byStar = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
  let sum = 0;
  for (const r of rows) {
    const s = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
    byStar[s] += 1;
    sum += r.rating;
  }
  const count = rows.length;
  return {
    count,
    avg: count ? sum / count : null,
    positive: count ? (byStar[4] + byStar[5]) / count : 0,
    negative: count ? (byStar[1] + byStar[2]) / count : 0,
    byStar
  };
}

const key = (p: { property: string; site: ReviewSite }) => `${p.property.trim().toLowerCase()}|${p.site}`;

/** Latest point at or before `day` for each property+site in scope. */
export function latestAsOf(history: RatingPoint[], day: string, f: Pick<ReviewFilters, 'site' | 'city' | 'property'>): Map<string, RatingPoint> {
  const out = new Map<string, RatingPoint>();
  for (const p of history) {
    if (p.day > day || !inScope(p, f)) continue;
    out.set(key(p), p); // history is sorted oldest -> newest
  }
  return out;
}

/**
 * Exact new ratings in [from, to] from the total-ratings counter:
 * (last count on/before `to`) − (last count before `from`). If tracking started inside the
 * period, the first count inside the period is the baseline. Counter resets are ignored.
 */
export function newRatings(history: RatingPoint[], from: string, to: string, f: Pick<ReviewFilters, 'site' | 'city' | 'property'>): number {
  const end = latestAsOf(history, to, f);
  const before = latestAsOf(history, previousDay(from), f);
  let total = 0;
  for (const [k, last] of end) {
    if (last.ratingsCount == null) continue;
    let base = before.get(k)?.ratingsCount ?? null;
    if (base == null) {
      const first = history.find((p) => key(p) === k && p.day >= from && p.ratingsCount != null);
      base = first?.ratingsCount ?? null;
    }
    if (base != null && last.ratingsCount >= base) total += last.ratingsCount - base;
  }
  return total;
}

function previousDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

export interface CurrentRating { site: ReviewSite; avgRating: number | null; totalRatings: number; properties: number }

/** Average current rating and summed total ratings per site, as of `day`. */
export function currentRatings(history: RatingPoint[], day: string, f: Pick<ReviewFilters, 'site' | 'city' | 'property'>): CurrentRating[] {
  const latest = [...latestAsOf(history, day, f).values()];
  return (['makemytrip', 'goibibo'] as ReviewSite[])
    .filter((s) => f.site === 'all' || f.site === s)
    .map((site) => {
      const pts = latest.filter((p) => p.site === site);
      const rated = pts.filter((p) => p.rating != null);
      return {
        site,
        avgRating: rated.length ? rated.reduce((a, p) => a + (p.rating as number), 0) / rated.length : null,
        totalRatings: pts.reduce((a, p) => a + (p.ratingsCount ?? 0), 0),
        properties: pts.length
      };
    });
}

export interface PeriodSummary {
  periodStart: string;
  periodLabel: string;
  scope: string;           // property or city name, or "All properties"
  city: string;
  site: ReviewSite | 'all';
  avgRating: number | null;
  totalRatings: number;
  newRatings: number;
  newReviews: number;
  avgStars: number | null;
  positivePct: number;
  negativePct: number;
}

/** One row per bucket for the given scope (used by charts and CSV). */
export function summarizeByPeriod(
  history: RatingPoint[], reviews: ReviewLogRow[], f: ReviewFilters, g: Granularity, scopeName: string, city = ''
): PeriodSummary[] {
  return bucketsBetween(f.from, f.to, g).map((start, i, all) => {
    const nextStart = all[i + 1];
    const end = nextStart ? previousDay(nextStart) : f.to;
    const bFrom = start < f.from ? f.from : start;
    const bTo = end > f.to ? f.to : end;
    const rows = filterReviews(reviews, { ...f, from: bFrom, to: bTo });
    const stars = starStats(rows);
    const current = currentRatings(history, bTo, f).filter((c) => c.properties > 0);
    const rated = current.filter((c) => c.avgRating != null);
    return {
      periodStart: start,
      periodLabel: bucketLabel(start, g),
      scope: scopeName,
      city,
      site: f.site,
      avgRating: rated.length ? rated.reduce((a, c) => a + (c.avgRating as number), 0) / rated.length : null,
      totalRatings: current.reduce((a, c) => a + c.totalRatings, 0),
      newRatings: newRatings(history, bFrom, bTo, f),
      newReviews: stars.count,
      avgStars: stars.avg,
      positivePct: stars.positive,
      negativePct: stars.negative
    };
  });
}

export interface EntityRow {
  name: string;
  city: string;
  mmt: { rating: number | null; label: string; ratings: number | null } | null;
  goibibo: { rating: number | null; ratings: number | null; reviews: number | null } | null;
  avgRating: number | null;
  ratingChange: number | null;   // vs the start of the previous period
  newRatings: number;
  newReviews: number;
  avgStars: number | null;
  negativePct: number;
}

/** Property (or city) comparison rows for the selected period. */
export function entityRows(
  level: 'property' | 'city', history: RatingPoint[], reviews: ReviewLogRow[], f: ReviewFilters,
  catalog: Array<{ property: string; city: string }>
): EntityRow[] {
  const names = level === 'property'
    ? catalog.filter((c) => f.city === 'all' || same(c.city, f.city)).map((c) => ({ name: c.property, city: c.city }))
    : [...new Set(catalog.map((c) => c.city).filter(Boolean))].map((c) => ({ name: c, city: c }));
  const prev = previousPeriod(f.from, f.to);
  return names.map(({ name, city }) => {
    const scope = level === 'property' ? { ...f, property: name } : { ...f, city: name, property: 'all' as const };
    const latest = [...latestAsOf(history, f.to, scope).values()];
    const mmtPts = latest.filter((p) => p.site === 'makemytrip');
    const giPts = latest.filter((p) => p.site === 'goibibo');
    const avg = (pts: RatingPoint[]) => { const r = pts.filter((p) => p.rating != null); return r.length ? r.reduce((a, p) => a + (p.rating as number), 0) / r.length : null; };
    const sum = (pts: RatingPoint[], k: 'ratingsCount' | 'reviewsCount') => pts.length ? pts.reduce((a, p) => a + (p[k] ?? 0), 0) : null;
    const scoped = latest.filter((p) => f.site === 'all' || p.site === f.site);
    const nowAvg = avg(scoped);
    const before = [...latestAsOf(history, prev.from, scope).values()].filter((p) => f.site === 'all' || p.site === f.site);
    const beforeAvg = avg(before);
    const rows = filterReviews(reviews, scope);
    const stars = starStats(rows);
    return {
      name, city,
      mmt: mmtPts.length ? { rating: avg(mmtPts), label: level === 'property' ? '' : '', ratings: sum(mmtPts, 'ratingsCount') } : null,
      goibibo: giPts.length ? { rating: avg(giPts), ratings: sum(giPts, 'ratingsCount'), reviews: sum(giPts, 'reviewsCount') } : null,
      avgRating: nowAvg,
      ratingChange: nowAvg != null && beforeAvg != null ? nowAvg - beforeAvg : null,
      newRatings: newRatings(history, f.from, f.to, scope),
      newReviews: stars.count,
      avgStars: stars.avg,
      negativePct: stars.negative
    };
  });
}

/** Average rating per bucket per site (for the trend chart). */
export function ratingTrend(history: RatingPoint[], f: ReviewFilters, g: Granularity) {
  return bucketsBetween(f.from, f.to, g).map((start, i, all) => {
    const next = all[i + 1];
    const end = next ? previousDay(next) : f.to;
    const point: Record<string, string | number | null> = { period: start, label: bucketLabel(start, g) };
    for (const c of currentRatings(history, end > f.to ? f.to : end, f)) point[c.site] = c.avgRating != null ? Math.round(c.avgRating * 100) / 100 : null;
    return point;
  });
}

export function travellerMix(rows: ReviewLogRow[]): Array<{ traveller: string; count: number }> {
  const m = new Map<string, number>();
  for (const r of rows) { const t = r.traveller || 'Not stated'; m.set(t, (m.get(t) ?? 0) + 1); }
  return [...m.entries()].map(([traveller, count]) => ({ traveller, count })).sort((a, b) => b.count - a.count);
}

export { bucketStart };
