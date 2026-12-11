import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePropertyFilter } from './propertyFilterContext';
import { apiGetShared, readPersisted } from '../services/api';
import { normalizeCompPrices, normalizeCompSets, type CompPrice, type Competitor, type RateRule } from '../lib/compAnalytics';
import { addDays, todayIST } from '../lib/stayDate';
import { isTrackedProperty } from '../lib/portfolio';

const REFRESH_MS = 2 * 60_000;
/** Competitor prices are loaded for this many past nights (plus future nights already captured). */
export const COMP_HISTORY_DAYS = 90;
const compPricingPath = () => `/comp-pricing?fromDate=${addDays(todayIST(), -COMP_HISTORY_DAYS)}&limit=10000`;

/** Comp sets (competitors + rate rules) and competitor price captures, refreshed while visible. */
export function useCompSets() {
  const filter = usePropertyFilter();
  // Starts from the copy saved in this browser (instant), then loads fresh data.
  const [saved] = useState(() => {
    const s = readPersisted('/comp-sets');
    if (!s) return null;
    const p = readPersisted(compPricingPath());
    try {
      return { sets: normalizeCompSets(s.json), prices: p ? normalizeCompPrices(p.json) : [], at: p ? Math.min(s.at, p.at) : s.at };
    } catch {
      return null;
    }
  });
  const [competitors, setCompetitors] = useState<Competitor[]>(() => saved?.sets.competitors ?? []);
  const [rules, setRules] = useState<RateRule[]>(() => saved?.sets.rules ?? []);
  const [prices, setPrices] = useState<CompPrice[]>(() => saved?.prices ?? []);
  const [loading, setLoading] = useState(!saved);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(() => (saved ? new Date(saved.at).toISOString() : null));

  /** `fresh`: a Reload skips the few-seconds shared answer. */
  const load = useCallback(async (fresh = false) => {
    try {
      const [s, p] = await Promise.all([
        apiGetShared('/comp-sets', { fresh, persist: true }),
        apiGetShared(compPricingPath(), { fresh, persist: true })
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
  // Always: only the dashboard's properties (lib/portfolio) and the comp sets they use.
  const visible = useMemo(() => {
    const ownRules = rules.filter(rule => isTrackedProperty(rule.housrProperty) && filter.matches(rule.housrProperty));
    const setIds = new Set(ownRules.map(rule => rule.compSetId));
    return {
      competitors: competitors.filter(c => setIds.has(c.compSetId)),
      rules: ownRules,
      prices: prices.filter(p => setIds.has(p.compSetId))
    };
  }, [competitors, rules, prices, filter]);

  return { ...visible, loading, error, updatedAt, reload: reloadFresh };
}
