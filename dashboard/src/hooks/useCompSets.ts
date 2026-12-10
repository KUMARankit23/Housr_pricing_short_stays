import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../services/api';
import { normalizeCompPrices, normalizeCompSets, type CompPrice, type Competitor, type RateRule } from '../lib/compAnalytics';
import { addDays, todayIST } from '../lib/stayDate';

const REFRESH_MS = 2 * 60_000;
/** Competitor prices are loaded for this many past nights (plus future nights already captured). */
export const COMP_HISTORY_DAYS = 90;

/** Comp sets (competitors + rate rules) and competitor price captures, refreshed while visible. */
export function useCompSets() {
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [rules, setRules] = useState<RateRule[]>([]);
  const [prices, setPrices] = useState<CompPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const from = addDays(todayIST(), -COMP_HISTORY_DAYS);
      const [s, p] = await Promise.all([
        apiFetch('/comp-sets'),
        apiFetch(`/comp-pricing?fromDate=${from}&limit=10000`)
      ]);
      if (!s.ok) throw new Error(`Comp sets unavailable (${s.status})`);
      const sets = normalizeCompSets(await s.json());
      setCompetitors(sets.competitors);
      setRules(sets.rules);
      setPrices(p.ok ? normalizeCompPrices(await p.json()) : []);
      setError(p.ok ? null : `Competitor prices unavailable (${p.status})`);
      setUpdatedAt(new Date().toISOString());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Comp sets unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  return { competitors, rules, prices, loading, error, updatedAt, reload: load };
}
