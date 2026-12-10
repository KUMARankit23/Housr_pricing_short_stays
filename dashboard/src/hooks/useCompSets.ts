import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePropertyFilter } from './propertyFilterContext';
import { apiGetShared } from '../services/api';
import { normalizeCompPrices, normalizeCompSets, type CompPrice, type Competitor, type RateRule } from '../lib/compAnalytics';
import { addDays, todayIST } from '../lib/stayDate';

const REFRESH_MS = 2 * 60_000;
/** Competitor prices are loaded for this many past nights (plus future nights already captured). */
export const COMP_HISTORY_DAYS = 90;

/** Comp sets (competitors + rate rules) and competitor price captures, refreshed while visible. */
export function useCompSets() {
  const filter = usePropertyFilter();
  const [competitors, setCompetitors] = useState<Competitor[]>([]);
  const [rules, setRules] = useState<RateRule[]>([]);
  const [prices, setPrices] = useState<CompPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  /** `fresh`: a Reload skips the few-seconds shared answer. */
  const load = useCallback(async (fresh = false) => {
    try {
      const from = addDays(todayIST(), -COMP_HISTORY_DAYS);
      const [s, p] = await Promise.all([
        apiGetShared('/comp-sets', { fresh }),
        apiGetShared(`/comp-pricing?fromDate=${from}&limit=10000`, { fresh })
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

  const reloadFresh = useCallback(() => load(true), [load]);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  // With a property chosen in the header search: only its rate rules, and only the comp sets those rules use
  // (a comp set can be shared by two Housr properties; the other property's rule is hidden).
  const visible = useMemo(() => {
    if (!filter.selected) return { competitors, rules, prices };
    const ownRules = rules.filter(rule => filter.matches(rule.housrProperty));
    const setIds = new Set(ownRules.map(rule => rule.compSetId));
    return {
      competitors: competitors.filter(c => setIds.has(c.compSetId)),
      rules: ownRules,
      prices: prices.filter(p => setIds.has(p.compSetId))
    };
  }, [competitors, rules, prices, filter]);

  return { ...visible, loading, error, updatedAt, reload: reloadFresh };
}
