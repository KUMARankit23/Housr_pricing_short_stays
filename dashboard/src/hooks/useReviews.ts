import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePropertyFilter } from './propertyFilterContext';
import { apiGetShared, readPersisted } from '../services/api';
import type { GuestReview, ReviewSnapshot } from '../types/review';
import type { RatingReading } from '../lib/ratings';
import { isTrackedProperty } from '../lib/portfolio';

const REFRESH_MS = 5 * 60_000;

function toSnapshot(value: unknown): ReviewSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const site = v.site === 'makemytrip' || v.site === 'goibibo' ? v.site : null;
  if (!site || typeof v.property !== 'string') return null;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const reviews = Array.isArray(v.reviews) ? (v.reviews as Partial<GuestReview>[]).map(r => ({
    rating: num(r.rating) ?? 0,
    title: String(r.title ?? ''),
    text: String(r.text ?? ''),
    author: String(r.author ?? ''),
    traveller: String(r.traveller ?? ''),
    when: String(r.when ?? '')
  })) : [];
  return {
    property: v.property,
    city: String(v.city ?? ''),
    site,
    rating: num(v.rating),
    scale: num(v.scale) ?? 5,
    label: String(v.label ?? ''),
    ratings_count: num(v.ratings_count),
    reviews_count: num(v.reviews_count),
    reviews,
    updated_at: String(v.updated_at ?? '')
  };
}

/** Latest MakeMyTrip / Goibibo rating snapshot per property (refreshed every 5 minutes). */
const parseSnapshots = (json: unknown) => (Array.isArray(json)
  ? json.map(toSnapshot).filter((x): x is ReviewSnapshot => x !== null && isTrackedProperty(x.property))
  : []);

/** Google star ratings (the extension saves the rating only, no reviews, as site "google"). */
const parseGoogle = (json: unknown): RatingReading[] => (Array.isArray(json) ? json : []).flatMap((x): RatingReading[] => {
  const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  if (v.site !== 'google' || typeof v.property !== 'string' || !isTrackedProperty(v.property)) return [];
  const rating = typeof v.rating === 'number' && Number.isFinite(v.rating) ? v.rating : null;
  const scale = typeof v.scale === 'number' && Number.isFinite(v.scale) ? v.scale : 5;
  return [{ property: v.property, site: 'google', rating, scale, updated_at: String(v.updated_at ?? '') }];
});

export function useReviews() {
  const filter = usePropertyFilter();
  // Starts from the copy saved in this browser (instant), then loads fresh data.
  const [data, setData] = useState<ReviewSnapshot[]>(() => parseSnapshots(readPersisted('/reviews')?.json));
  const [google, setGoogle] = useState<RatingReading[]>(() => parseGoogle(readPersisted('/reviews')?.json));
  const [error, setError] = useState<string | null>(null);

  /** `fresh`: a Reload skips the few-seconds shared answer. */
  const load = useCallback(async (fresh = false) => {
    try {
      const response = await apiGetShared('/reviews', { fresh, persist: true });
      if (!response.ok) throw new Error(`Reviews unavailable (${response.status})`);
      const json: unknown = await response.json();
      setData(parseSnapshots(json));
      setGoogle(parseGoogle(json));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reviews unavailable');
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  // Narrowed to the property chosen in the header search (if any).
  const visible = useMemo(() => (filter.active ? data.filter(s => filter.matches(s.property, s.city)) : data), [data, filter]);

  const byProperty = useCallback(
    (name: string) => visible.filter(s => s.property.trim().toLowerCase() === name.trim().toLowerCase()),
    [visible]
  );

  /** Every star reading (MakeMyTrip, Goibibo and Google), for the stars next to property names. */
  const ratings = useMemo<RatingReading[]>(() => [...data, ...google], [data, google]);

  return { data: visible, error, byProperty, ratings };
}
