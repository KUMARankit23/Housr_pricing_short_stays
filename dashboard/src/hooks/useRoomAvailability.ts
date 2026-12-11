import { useCallback, useEffect, useState } from 'react';
import { apiGetShared } from '../services/api';
import { parseRoomStatus, type RoomStatus } from '../lib/roomAvailability';
import { todayIST } from '../lib/stayDate';

/**
 * Re-read every minute while the page is visible, and at once when the tab comes back into view,
 * so a change in the sheet shows within about 1-2 minutes (the backend keeps a read for 60 s).
 */
export const ROOMS_REFRESH_MS = 60_000;

/** Our rooms available and sold per property per night (bookings sheet, read by the backend). */
export function useRoomAvailability() {
  const [data, setData] = useState<RoomStatus>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const load = useCallback(async (fresh = false) => {
    try {
      const r = await apiGetShared('/room-availability', { fresh });
      if (!r.ok) throw new Error(`Room availability unavailable (${r.status})`);
      const body: unknown = await r.json();
      const rows = (v: unknown) => (Array.isArray(v) ? v.filter(Array.isArray).map(row => row.map(String)) : []);
      const tables = Array.isArray(body) ? { available: rows(body) } : { available: rows((body as { available?: unknown })?.available), sold: rows((body as { sold?: unknown })?.sold), price: rows((body as { price?: unknown })?.price) };
      setData(parseRoomStatus(tables, todayIST()));
      setError(null);
      setCheckedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Room availability unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, ROOMS_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearTimeout(first); window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  return { data, loading, error, checkedAt };
}
