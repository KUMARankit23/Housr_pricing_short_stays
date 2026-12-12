// Single source of truth for number/date/currency display.
// Never hand-format strings; Intl handles lakh/crore grouping for en-IN.
const LOCALE = 'en-IN';
const TZ = 'Asia/Kolkata';

const MISSING = 'No data';
type MaybeNumber = number | null | undefined;
const isNumber = (n: MaybeNumber): n is number => typeof n === 'number' && Number.isFinite(n);

export const fmtInt = (n: MaybeNumber) => isNumber(n) ? new Intl.NumberFormat(LOCALE).format(n) : MISSING;   // 12,34,567
// Whole rupees by default (₹3,149, not ₹3,148.96): easier to read; pass `frac` for paise.
export const fmtINR = (n: MaybeNumber, frac = 0) => isNumber(n)
  ? new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'INR', minimumFractionDigits: frac, maximumFractionDigits: frac }).format(n)
  : MISSING;
export const fmtCompactINR = (n: MaybeNumber) => isNumber(n)
  ? new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(n) // ₹1.2L / ₹3.4Cr
  : MISSING;
export const fmtPct = (n: MaybeNumber, frac = 1) => isNumber(n)
  ? new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: frac }).format(n)     // pass 0.052 for 5.2%
  : MISSING;
// Apps Script returns sheet timestamps as zone-less India-time strings ("2026-12-08 13:56:44").
// `new Date()` would read those in the browser's zone, so pin them to +05:30.
const toDate = (d: Date | string) =>
  d instanceof Date ? d : new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(d.trim()) ? `${d.trim().replace(' ', 'T')}+05:30` : d);

export const fmtDate = (d: Date | string | null | undefined) => {
  if (!d) return 'N/A';
  try {
    const date = toDate(d);
    if (isNaN(date.getTime())) return 'N/A';
    return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }).format(date);
  } catch {
    return 'N/A';
  }
};

export const fmtDateTime = (d: Date | string | null | undefined) => {
  if (!d) return 'N/A';
  try {
    const date = toDate(d);
    if (isNaN(date.getTime())) return 'N/A';
    return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ, timeZoneName: 'short' }).format(date);
  } catch {
    return 'N/A';
  }
};
/** "1:05 pm" in India time. */
export const fmtTime = (d: Date | string | null | undefined) => {
  if (!d) return '';
  const date = toDate(d);
  return isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(date);
};

export const fmtRelative = (d: Date | string) => {
  const s = Math.round((new Date(d).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
  for (const [unit, secs] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const)
    if (Math.abs(s) >= secs) return rtf.format(Math.round(s / secs), unit);
  return rtf.format(s, 'second');
};

// Backward-compatible aliases
export const formatINR = fmtINR;
export const formatINRExact = fmtINR;
export const formatCaptureDate = fmtDateTime;
export const formatNumber = fmtInt;
export const formatPercent = fmtPct;
export const formatTimestamp = fmtDateTime;
export const formatCheckinDate = fmtDate;
