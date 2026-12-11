import { useCallback, useEffect, useState } from 'react';
import { EMPTY_SS, SS_TABS, parseShortStaySheets, ssCsvUrl, type ShortStayData } from '../lib/shortStayBookings';
import { todayIST } from '../lib/stayDate';

const REFRESH_MS = 5 * 60_000;

/**
 * Housr's own rooms sold / empty / average price per property per day, from the
 * "SS Pricing & Availability" Google Sheet (public CSV export, read in the browser).
 */
export function useShortStayBookings() {
  const [data, setData] = useState<ShortStayData>(EMPTY_SS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const get = async (gid: string) => {
        const r = await fetch(ssCsvUrl(gid), { credentials: 'omit' });
        if (!r.ok) throw new Error(`Bookings sheet unavailable (${r.status})`);
        return r.text();
      };
      const [booked, availability, arr] = await Promise.all([get(SS_TABS.booked), get(SS_TABS.availability), get(SS_TABS.arr)]);
      setData(parseShortStaySheets({ booked, availability, arr }, todayIST()));
      setError(null);
      setUpdatedAt(new Date().toISOString());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Bookings sheet unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);

  return { data, loading, error, updatedAt };
}
