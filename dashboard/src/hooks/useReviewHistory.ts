import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { normalizeHistory, normalizeLog, type RatingPoint, type ReviewLogRow } from '../lib/reviewAnalytics';

const REFRESH_MS = 5 * 60_000;

/** Full review log + rating history (refreshed every 5 minutes while visible). */
export function useReviewHistory() {
  const [log, setLog] = useState<ReviewLogRow[]>([]);
  const [history, setHistory] = useState<RatingPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [l, h] = await Promise.all([apiFetch('/reviews/log'), apiFetch('/ratings/history')]);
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

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  return { log, history, loading, error, updatedAt, reload: load };
}
