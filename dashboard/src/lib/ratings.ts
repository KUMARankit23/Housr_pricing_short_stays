// The latest guest stars (out of 5) per website, shown next to every property name.
// "Latest" = the newest reading the extension saved, whatever night is picked.
import { latestCompRatings, type CompPrice } from './compAnalytics';

export const RATING_SITES = [
  { id: 'makemytrip', short: 'MMT', label: 'MakeMyTrip' },
  { id: 'goibibo', short: 'Goibibo', label: 'Goibibo' },
  { id: 'google', short: 'Google', label: 'Google' }
] as const;

export type RatingSite = (typeof RATING_SITES)[number]['id'];
export type SiteRatings = Partial<Record<RatingSite, number>>;
/** One saved star rating of a Housr property (a Reviews-sheet row). */
export interface RatingReading { property: string; site: RatingSite; rating: number | null; scale: number; updated_at: string }

const key = (name: string) => name.trim().toLowerCase();
const outOf5 = (rating: number, scale: number) => (scale && scale !== 5 ? (rating / scale) * 5 : rating);
const valid = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Housr properties: the newest rating snapshot per property and website, by lower-case name. */
export function housrRatingIndex(snapshots: RatingReading[]): Map<string, SiteRatings> {
  const newest = new Map<string, RatingReading>();
  for (const s of snapshots) {
    if (!valid(s.rating)) continue;
    const k = `${key(s.property)}|${s.site}`;
    const prev = newest.get(k);
    if (!prev || (prev.updated_at || '') <= (s.updated_at || '')) newest.set(k, s);
  }
  const out = new Map<string, SiteRatings>();
  for (const s of newest.values()) {
    const p = key(s.property);
    out.set(p, { ...out.get(p), [s.site]: outOf5(s.rating as number, s.scale) });
  }
  return out;
}

/** Competitors: the newest captured rating per competitor and website, by comp id. */
export function compRatingIndex(prices: CompPrice[]): Map<string, SiteRatings> {
  const out = new Map<string, SiteRatings>();
  for (const p of latestCompRatings(prices).values()) {
    if (!valid(p.rating)) continue;
    out.set(p.compId, { ...out.get(p.compId), [p.site]: p.rating });
  }
  return out;
}

/** The ratings of one Housr property (by name). */
export const ratingsOf = (index: Map<string, SiteRatings>, name: string): SiteRatings | undefined => index.get(key(name));
