import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePropertyFilter } from './propertyFilterContext';
import { apiGetShared, readPersisted } from '../services/api';
import { normalizeHistory, normalizeLog, type RatingPoint, type ReviewLogRow } from '../lib/reviewAnalytics';
import { onlyTracked } from '../lib/portfolio';

const REFRESH_MS = 5 * 60_000;

/** Full review log + rating history (refreshed every 5 minutes while visible). */
export function useReviewHistory() {
  const filter = usePropertyFilter();
  // Starts from the copy saved in this browser (instant), then loads fresh data.
  const [saved] = useState(() => {
    const l = readPersisted('/reviews/log');
    const h = readPersisted('/ratings/history');
    return l && h ? { log: normalizeLog(Array.isArray(l.json) ? l.json : []), history: normalizeHistory(Array.isArray(h.json) ? h.json : []), at: Math.min(l.at, h.at) } : null;
  });
  const [log, setLog] = useState<ReviewLogRow[]>(() => saved?.log ?? []);
  const [history, setHistory] = useState<RatingPoint[]>(() => saved?.history ?? []);
  const [loading, setLoading] = useState(!saved);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(() => (saved ? new Date(saved.at).toISOString() : null));

  /** `fresh`: a Reload skips the few-seconds shared answer. */
  const load = useCallback(async (fresh = false) => {
    try {
      const [l, h] = await Promise.all([apiGetShared('/reviews/log', { fresh, persist: true }), apiGetShared('/ratings/history', { fresh, persist: true })]);
      if (!l.ok || !h.ok) throw new Error(`Review data unavailable (${l.status}/${h.status})`);
      const [lj, hj]: unknown[] = await Promise.all([l.json(), h.json()]);
      setLog(normalizeLog(Array.isArray(lj) ? lj : []));
      setHistory(normalizeHistory(Array.isArray(hj) ? hj : []));
      setError(null);
      setUpdatedAt(new Date().toISOString());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review data unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  const reloadFresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  // Narrowed to the property chosen in the header search (if any).
  // Only the dashboard's properties (lib/portfolio).
  const visibleLog = useMemo(() => {
    const own = onlyTracked(log, r => r.property);
    return filter.active ? own.filter(r => filter.matches(r.property, r.city)) : own;
  }, [log, filter]);
  const visibleHistory = useMemo(() => {
    const own = onlyTracked(history, r => r.property);
    return filter.active ? own.filter(r => filter.matches(r.property, r.city)) : own;
  }, [history, filter]);

  return { log: visibleLog, history: visibleHistory, loading, error, updatedAt, reload: reloadFresh };
}
