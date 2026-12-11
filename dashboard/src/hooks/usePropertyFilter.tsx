import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PropertyFilterContext, sameProperty, type PropertyFilterValue, type PropertyRef } from './propertyFilterContext';
import { CITIES, canonicalCity, cityOfProperty } from '../lib/portfolio';

const STORAGE_KEY = 'housr-property-filter';
const CITY_KEY = 'housr-city-filter';

function readStoredCity(): string | null {
  try {
    const raw = window.sessionStorage.getItem(CITY_KEY);
    return raw && CITIES.includes(raw) ? raw : null;
  } catch {
    return null;
  }
}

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

/** Holds the property chosen in the header search and the chosen city. Every data hook narrows its rows to them. */
export function PropertyFilterProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<PropertyRef | null>(readStored);
  const [city, setCityState] = useState<string | null>(readStoredCity);

  useEffect(() => {
    try {
      if (city) window.sessionStorage.setItem(CITY_KEY, city);
      else window.sessionStorage.removeItem(CITY_KEY);
    } catch {
      // Storage can be unavailable (private mode); the filter still works in memory.
    }
  }, [city]);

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
    if (!name) return;
    setSelected({ name, city: property.city.trim() });
    // A property in another city would show nothing: switch the city to it.
    setCityState(current => {
      if (!current) return current;
      const own = cityOfProperty(name, property.city);
      return own && own !== current ? (CITIES.includes(own) ? own : null) : current;
    });
  }, []);
  const clear = useCallback(() => setSelected(null), []);
  const setCity = useCallback((next: string | null) => {
    const value = next ? canonicalCity(next) : null;
    setCityState(value || null);
    if (value) setSelected(current => (current && cityOfProperty(current.name, current.city) !== value ? null : current));
  }, []);
  const matches = useCallback(
    (name: string | null | undefined, rowCity?: string | null) =>
      (!selected || sameProperty(name, rowCity, selected)) && (!city || cityOfProperty(name, rowCity) === city),
    [selected, city]
  );

  const active = !!selected || !!city;
  const value = useMemo<PropertyFilterValue>(
    () => ({ selected, select, clear, city, setCity, active, matches }),
    [selected, select, clear, city, setCity, active, matches]
  );
  return <PropertyFilterContext.Provider value={value}>{children}</PropertyFilterContext.Provider>;
}
