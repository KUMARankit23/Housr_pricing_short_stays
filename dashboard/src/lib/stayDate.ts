// One-night stay dates. Every price is for check-in on day D and check-out on D+1.
// Dates are plain YYYY-MM-DD strings in India time (Asia/Kolkata).

const IST = 'Asia/Kolkata';

export function todayIST(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function isYmd(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Calendar arithmetic on YYYY-MM-DD, independent of the browser's time zone. */
export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  const toUtc = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

const dayFormatter = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function asUtcDate(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** "Mon 8 Dec" */
export function formatDay(ymd: string): string {
  return dayFormatter.format(asUtcDate(ymd));
}

/** "8 Dec" */
export function formatShortDay(ymd: string): string {
  return shortFormatter.format(asUtcDate(ymd));
}

/** "Mon 8 Dec → Tue 9 Dec" */
export function formatStayNight(checkin: string): string {
  return `${formatDay(checkin)} → ${formatDay(addDays(checkin, 1))}`;
}

/** "Today", "Tomorrow", "Yesterday", or "" */
export function relativeDayLabel(ymd: string, today: string = todayIST()): string {
  const delta = diffDays(today, ymd);
  if (delta === 0) return 'Tonight';
  if (delta === 1) return 'Tomorrow';
  if (delta === -1) return 'Last night';
  return '';
}

/** Normalise whatever the sheet stores for check-in (YYYY-MM-DD or ISO) to YYYY-MM-DD. */
export function checkinDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return match ? match[1] : null;
}

/** Sorted unique check-in days present in the records (ascending). */
export function availableStayDays(records: Array<{ checkin: string }>): string[] {
  const days = new Set<string>();
  for (const record of records) {
    const day = checkinDay(record.checkin);
    if (day) days.add(day);
  }
  return [...days].sort();
}
