// Housr's own short-stay bookings, read from the "SS Pricing & Availability" Google Sheet.
// Read-only: the dashboard downloads the sheet's public CSV export in the browser.
// No backend, extension or API is involved.
//
//   Daily Booked                 → rooms sold (nights) and revenue per property per day
//   Daily Availability SS Rooms  → rooms still empty per property per day
//   Daily ARR                    → average price per sold room per property per day
//
//   total rooms = sold + empty;  sold out = 0 empty rooms and at least 1 sold.

export const SS_SHEET_ID = '1P7-pXA7P7K7MFRPG79-4xQmMy1gGeK5vymCMcFTOdmI';
export const SS_TABS = { booked: '0', availability: '624527905', arr: '1923776390' } as const;
export const SS_SHEET_URL = `https://docs.google.com/spreadsheets/d/${SS_SHEET_ID}/edit`;
export const ssCsvUrl = (gid: string) => `https://docs.google.com/spreadsheets/d/${SS_SHEET_ID}/export?format=csv&gid=${gid}`;

/** One property on one night. `empty` and `total` are null when the sheet has no empty-room count for that day. */
export interface DayBooking {
  property: string;
  night: string;
  sold: number;
  revenue: number;
  arr: number | null;
  empty: number | null;
  total: number | null;
  soldOut: boolean;
}

export interface ShortStayData {
  /** key(property) → night (YYYY-MM-DD) → figures */
  booked: Map<string, Map<string, { sold: number; revenue: number; name: string }>>;
  empty: Map<string, Map<string, number>>;
  arr: Map<string, Map<string, number>>;
}

export const EMPTY_SS: ShortStayData = { booked: new Map(), empty: new Map(), arr: new Map() };

/** Minimal RFC-4180 CSV reader (quoted cells, "" escapes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** "5,685" → 5685; "" or text → null. */
export function num(cell: string | undefined): number | null {
  if (cell == null) return null;
  const t = cell.replace(/[₹,\s]/g, '');
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/**
 * The same building is spelt differently across sheets ("HSR-1" / "Housr HSR 1", "Benson" / "Housr Benson").
 * Compare without case, spaces, punctuation or a leading "Housr".
 */
const ALIASES: Record<string, string> = {
  '24colivinginkoramangala': '24koramangala'
};
export function propertyKey(name: string): string {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^housr/, '');
  return ALIASES[k] ?? k;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

/** The year a month belongs to: taken from the Daily ARR tab's full dates, else this year. */
function yearResolver(arrHeader: string[], today: string) {
  const byMonth = new Map<number, number>();
  for (const h of arrHeader) {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(h.trim());
    if (m && !byMonth.has(Number(m[2]))) byMonth.set(Number(m[2]), Number(m[3]));
  }
  const thisYear = Number(today.slice(0, 4));
  return (month: number) => byMonth.get(month) ?? thisYear;
}

/** Property rows only: city summary rows carry a number (their ARR) where the city should be. */
const isPropertyRow = (r: string[]) => !!r[0]?.trim() && !!r[1]?.trim() && num(r[1]) == null;

function put<T>(map: Map<string, Map<string, T>>, key: string, night: string, value: T) {
  let inner = map.get(key);
  if (!inner) { inner = new Map(); map.set(key, inner); }
  if (!inner.has(night)) inner.set(night, value);
}

/** Build the lookup from the three CSV exports. `today` is only used to place month-only headers in a year. */
export function parseShortStaySheets(csv: { booked: string; availability: string; arr: string }, today: string): ShortStayData {
  const out: ShortStayData = { booked: new Map(), empty: new Map(), arr: new Map() };
  const arrRows = parseCsv(csv.arr);
  const yearOf = yearResolver(arrRows[0] ?? [], today);

  // Daily ARR: header D/M/YYYY.
  const arrHeader = arrRows[0] ?? [];
  const arrCols = arrHeader.map((h) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(h.trim());
    return m ? `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}` : null;
  });
  for (const r of arrRows.slice(1)) {
    if (!isPropertyRow(r)) continue;
    const key = propertyKey(r[0]);
    arrCols.forEach((night, i) => {
      const v = night ? num(r[i]) : null;
      if (night && v != null && v > 0) put(out.arr, key, night, v);
    });
  }

  // Daily Booked: header "11.Dec" over a Nights column; Revenue is the column after it.
  const bookedRows = parseCsv(csv.booked);
  const bookedCols: { night: string; col: number }[] = [];
  (bookedRows[0] ?? []).forEach((h, i) => {
    const m = /^(\d{1,2})\.\s*([A-Za-z]{3})/.exec(h.trim());
    const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
    if (m && month) bookedCols.push({ night: `${yearOf(month)}-${pad(month)}-${pad(Number(m[1]))}`, col: i });
  });
  for (const r of bookedRows.slice(1)) {
    if (!isPropertyRow(r)) continue;
    const key = propertyKey(r[0]);
    for (const { night, col } of bookedCols) {
      const sold = num(r[col]);
      if (sold == null) continue;
      put(out.booked, key, night, { sold, revenue: num(r[col + 1]) ?? 0, name: r[0].trim() });
    }
  }

  // Daily Availability SS Rooms: header "12-11" = month-day.
  const availRows = parseCsv(csv.availability);
  const availCols = (availRows[0] ?? []).map((h) => {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(h.trim());
    if (!m) return null;
    const month = Number(m[1]);
    return month >= 1 && month <= 12 ? `${yearOf(month)}-${pad(month)}-${pad(Number(m[2]))}` : null;
  });
  for (const r of availRows.slice(1)) {
    if (!isPropertyRow(r)) continue;
    const key = propertyKey(r[0]);
    availCols.forEach((night, i) => {
      const v = night ? num(r[i]) : null;
      if (night && v != null) put(out.empty, key, night, v);
    });
  }
  return out;
}

/** Housr's own figures for one property on one night, or null when the sheet has nothing for it. */
export function bookingFor(data: ShortStayData, property: string, night: string): DayBooking | null {
  const key = propertyKey(property);
  const b = data.booked.get(key)?.get(night);
  const empty = data.empty.get(key)?.get(night) ?? null;
  if (!b && empty == null) return null;
  const sold = b?.sold ?? 0;
  const revenue = b?.revenue ?? 0;
  const arr = sold > 0 ? (data.arr.get(key)?.get(night) ?? Math.round(revenue / sold)) : null;
  return {
    property,
    night,
    sold,
    revenue,
    arr,
    empty,
    total: empty == null ? null : sold + empty,
    soldOut: empty === 0 && sold > 0
  };
}

/** "₹1,421" (whole rupees); "—" when there is no price. */
export const formatInr = (v: number | null) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
