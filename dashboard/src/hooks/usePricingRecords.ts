import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePropertyFilter } from './propertyFilterContext';
import { sheetsApi } from '../services/sheetsApi';
import type { PricingRecord } from '../types/pricing';
import { hasIncompletePricingData } from '../lib/metrics';

export type DataState = 'LIVE' | 'DEMO' | 'INCOMPLETE' | 'UNAVAILABLE';
const AUTO_REFRESH_INTERVAL_MS = 60_000;

export interface PropertyView {
  id: string;
  name: string;
  city: string;
  active: boolean | null;
  housrUrl?: string;
  mmtUrl?: string;
  goibiboUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface RemoteData<T> {
  data: T;
  loading: boolean;
  error: Error | null;
  dataState: DataState;
  updatedAt: string | null;
  retry: () => Promise<void>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

async function withTimeout<T>(request: Promise<T>, source: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`${source} request timed out.`)), 15000);
      })
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function normalizeProperty(value: unknown): PropertyView {
  const record = isObject(value) ? value : {};
  const active = typeof record.active === 'boolean'
    ? record.active
    : typeof record.isActive === 'boolean' ? record.isActive : null;
  return {
    id: optionalString(record.id) ?? '',
    name: optionalString(record.name) ?? '',
    city: optionalString(record.city) ?? '',
    active,
    housrUrl: optionalString(record.housrUrl),
    mmtUrl: optionalString(record.mmtUrl) ?? optionalString(record.makemytripUrl),
    goibiboUrl: optionalString(record.goibiboUrl),
    createdAt: optionalString(record.createdAt),
    updatedAt: optionalString(record.updatedAt)
  };
}

function pricingState(records: PricingRecord[]): DataState {
  return records.length === 0 ? 'UNAVAILABLE' : hasIncompletePricingData(records) ? 'INCOMPLETE' : 'LIVE';
}

function propertiesState(properties: PropertyView[]): DataState {
  return properties.length === 0
    ? 'UNAVAILABLE'
    : properties.some(property => !property.id || !property.name || !property.city || property.active === null)
      ? 'INCOMPLETE'
      : 'LIVE';
}

/**
 * Pricing rows, narrowed to the property chosen in the header search (if any).
 * Starts from the copy saved in this browser (instant), then loads fresh data.
 */
export function usePricingRecords(): RemoteData<PricingRecord[]> {
  const filter = usePropertyFilter();
  const requestInFlight = useRef(false);
  const [saved] = useState(() => sheetsApi.cachedPricingRecords());
  const [data, setData] = useState<PricingRecord[]>(() => saved?.data ?? []);
  const [loading, setLoading] = useState(!saved);
  const [error, setError] = useState<Error | null>(null);
  const [dataState, setDataState] = useState<DataState>(() => (saved ? pricingState(saved.data) : 'UNAVAILABLE'));
  const [updatedAt, setUpdatedAt] = useState<string | null>(() => (saved ? new Date(saved.at).toISOString() : null));
  const intervalRef = useRef<number | undefined>(undefined);

  const load = useCallback(async (fresh = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    try {
      const records = await withTimeout(sheetsApi.getPricingRecords(undefined, { fresh }), 'Pricing');
      setData(records);
      setError(null);
      setUpdatedAt(new Date().toISOString());
      setDataState(pricingState(records));
    } catch (requestError) {
      const normalizedError = requestError instanceof Error
        ? requestError
        : new Error('Unable to load pricing records.');
      setError(normalizedError);
      setData([]);
      setUpdatedAt(null);
      setDataState('UNAVAILABLE');
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }, []);
  const retry = useCallback(async () => {
    if (requestInFlight.current) return;
    setLoading(true);
    setError(null);
    await load(true);
  }, [load]);

  useEffect(() => {
    void load();
    
    const refresh = () => {
      // Only refresh if document is visible
      if (document.visibilityState === 'visible') {
        void load();
      }
    };
    
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // Resume: load immediately when visible
        void load();
        // Restart interval
        intervalRef.current = window.setInterval(refresh, AUTO_REFRESH_INTERVAL_MS);
      } else {
        // Pause: clear interval when hidden
        if (intervalRef.current !== undefined) {
          window.clearInterval(intervalRef.current);
          intervalRef.current = undefined;
        }
      }
    };
    
    intervalRef.current = window.setInterval(refresh, AUTO_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      if (intervalRef.current !== undefined) {
        window.clearInterval(intervalRef.current);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [load]);

  const visible = useMemo(
    () => (filter.selected ? data.filter(record => filter.matches(record.property, record.city)) : data),
    [data, filter]
  );
  return { data: visible, loading, error, dataState, updatedAt, retry };
}

/**
 * Property_Master rows. Narrowed to the chosen property unless `all` is set (the header search needs every property).
 * Starts from the copy saved in this browser (instant), then loads fresh data.
 */
export function useProperties({ all = false }: { all?: boolean } = {}): RemoteData<PropertyView[]> {
  const filter = usePropertyFilter();
  const requestInFlight = useRef(false);
  const [saved] = useState(() => {
    const cached = sheetsApi.cachedProperties();
    return cached ? { data: cached.data.map(normalizeProperty), at: cached.at } : null;
  });
  const [data, setData] = useState<PropertyView[]>(() => saved?.data ?? []);
  const [loading, setLoading] = useState(!saved);
  const [error, setError] = useState<Error | null>(null);
  const [dataState, setDataState] = useState<DataState>(() => (saved ? propertiesState(saved.data) : 'UNAVAILABLE'));
  const [updatedAt, setUpdatedAt] = useState<string | null>(() => (saved ? new Date(saved.at).toISOString() : null));
  const intervalRef = useRef<number | undefined>(undefined);

  const load = useCallback(async (fresh = false) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    try {
      const response = await withTimeout(sheetsApi.getProperties({ fresh }), 'Properties');
      const properties = response.map(normalizeProperty);
      setData(properties);
      setError(null);
      setUpdatedAt(new Date().toISOString());
      setDataState(propertiesState(properties));
    } catch (requestError) {
      const normalizedError = requestError instanceof Error
        ? requestError
        : new Error('Unable to load properties.');
      setError(normalizedError);
      setData([]);
      setUpdatedAt(null);
      setDataState('UNAVAILABLE');
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }, []);
  const retry = useCallback(async () => {
    if (requestInFlight.current) return;
    setLoading(true);
    setError(null);
    await load(true);
  }, [load]);

  useEffect(() => {
    void load();
    
    const refresh = () => {
      // Only refresh if document is visible
      if (document.visibilityState === 'visible') {
        void load();
      }
    };
    
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // Resume: load immediately when visible
        void load();
        // Restart interval
        intervalRef.current = window.setInterval(refresh, AUTO_REFRESH_INTERVAL_MS);
      } else {
        // Pause: clear interval when hidden
        if (intervalRef.current !== undefined) {
          window.clearInterval(intervalRef.current);
          intervalRef.current = undefined;
        }
      }
    };
    
    intervalRef.current = window.setInterval(refresh, AUTO_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      if (intervalRef.current !== undefined) {
        window.clearInterval(intervalRef.current);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [load]);

  const visible = useMemo(
    () => (all || !filter.selected ? data : data.filter(property => filter.matches(property.name, property.city))),
    [data, filter, all]
  );
  return { data: visible, loading, error, dataState, updatedAt, retry };
}
