import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PropertyFilterContext, sameProperty, type PropertyFilterValue, type PropertyRef } from './propertyFilterContext';

const STORAGE_KEY = 'housr-property-filter';

function readStored(): PropertyRef | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PropertyRef>;
    return typeof parsed.name === 'string' && parsed.name.trim()
      ? { name: parsed.name.trim(), city: typeof parsed.city === 'string' ? parsed.city.trim() : '' }
      : null;
  } catch {
    return null;
  }
}

/** Holds the property chosen in the header search. Every data hook narrows its rows to it. */
export function PropertyFilterProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<PropertyRef | null>(readStored);

  useEffect(() => {
    try {
      if (selected) window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
      else window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage can be unavailable (private mode); the filter still works in memory.
    }
  }, [selected]);

  const select = useCallback((property: PropertyRef) => {
    const name = property.name.trim();
    if (name) setSelected({ name, city: property.city.trim() });
  }, []);
  const clear = useCallback(() => setSelected(null), []);
  const matches = useCallback(
    (name: string | null | undefined, city?: string | null) => !selected || sameProperty(name, city, selected),
    [selected]
  );

  const value = useMemo<PropertyFilterValue>(() => ({ selected, select, clear, matches }), [selected, select, clear, matches]);
  return <PropertyFilterContext.Provider value={value}>{children}</PropertyFilterContext.Provider>;
}
