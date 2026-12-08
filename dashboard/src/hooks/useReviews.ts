import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import type { GuestReview, ReviewSnapshot } from '../types/review';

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
export function useReviews() {
  const [data, setData] = useState<ReviewSnapshot[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await apiFetch('/reviews');
      if (!response.ok) throw new Error(`Reviews unavailable (${response.status})`);
      const json: unknown = await response.json();
      setData(Array.isArray(json) ? json.map(toSnapshot).filter((x): x is ReviewSnapshot => x !== null) : []);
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

  const byProperty = useCallback(
    (name: string) => data.filter(s => s.property.trim().toLowerCase() === name.trim().toLowerCase()),
    [data]
  );

  return { data, error, byProperty };
}
