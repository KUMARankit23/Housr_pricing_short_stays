// Day / week / month / year buckets in India time. Weeks run Monday–Sunday.
import { addDays, checkinDay } from './stayDate';

export type Granularity = 'day' | 'week' | 'month' | 'year';

export const GRANULARITY_LABEL: Record<Granularity, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };

/** YYYY-MM-DD (India time) for a timestamp / ISO string / "YYYY-MM-DD HH:MM:SS" sheet value. */
export function istDay(value: string | number | Date | null | undefined): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') {
    const plain = checkinDay(value);
    // Sheet timestamps without a zone ("2026-12-08 13:56:44") are already India time.
    if (plain && !/[TZ]|[+-]\d{2}:?\d{2}$/.test(value.slice(10))) return plain;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function weekday(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday = 0
}

/** Start day (YYYY-MM-DD) of the bucket containing `day`. */
export function bucketStart(day: string, g: Granularity): string {
  if (g === 'day') return day;
  if (g === 'week') return addDays(day, -weekday(day));
  if (g === 'month') return `${day.slice(0, 7)}-01`;
  return `${day.slice(0, 4)}-01-01`;
}

/** Human label: "8 Dec 2026", "Week of 7 Dec 2026", "Dec 2026", "2026". */
export function bucketLabel(start: string, g: Granularity): string {
  const [y, m, d] = start.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dm = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(date);
  if (g === 'day') return dm({ day: 'numeric', month: 'short', year: 'numeric' });
  if (g === 'week') return `Week of ${dm({ day: 'numeric', month: 'short', year: 'numeric' })}`;
  if (g === 'month') return dm({ month: 'short', year: 'numeric' });
  return String(y);
}

/** Every bucket start between from..to (inclusive), oldest first. */
export function bucketsBetween(from: string, to: string, g: Granularity): string[] {
  const out: string[] = [];
  let cur = bucketStart(from, g);
  const last = bucketStart(to, g);
  for (let guard = 0; guard < 5000 && cur <= last; guard++) {
    out.push(cur);
    if (g === 'day') cur = addDays(cur, 1);
    else if (g === 'week') cur = addDays(cur, 7);
    else if (g === 'month') { const [y, m] = cur.split('-').map(Number); cur = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; }
    else cur = `${Number(cur.slice(0, 4)) + 1}-01-01`;
  }
  return out;
}

/** The same-length period immediately before [from, to]. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}
