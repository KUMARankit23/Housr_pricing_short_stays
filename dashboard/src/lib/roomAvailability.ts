// Our rooms per property per night, from the short-stay bookings sheet. The backend reads it
// (signed-in users only) and sends three tables, as the sheet shows them:
//   available: "Daily Availability SS Rooms": "Property, City, Total, Rates, 12-11, 12-12, …" (month-day)
//   sold:      "Daily Booked", reduced by Apps Script to "Property, City, 11.Dec, 12.Dec, …" = rooms sold
//   price:     "Daily ARR": "Property, City, 11/12/2026, …" = average price per sold room (day/month/year)
// Revenue never reaches the dashboard.

export interface RoomCounts { available: number | null; sold: number | null; price: number | null }
/** key(property) → night (YYYY-MM-DD) → rooms available / sold, average sold price */
export type RoomStatus = Map<string, Map<string, RoomCounts>>;

/** "1,850" → 1850; "" or text → null. */
export function num(cell: string | undefined): number | null {
  if (cell == null) return null;
  const t = cell.replace(/[₹,\s]/g, '');
  if (t === '' || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/**
 * The same building is spelt differently ("HSR-1" / "Housr HSR 1", "Garrett" / "Housr Garrett"):
 * compare without case, spaces, punctuation or a leading "Housr".
 */
const ALIASES: Record<string, string> = {
  '24colivinginkoramangala': '24koramangala'
};
export function propertyKey(name: string): string {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^housr/, '');
  return ALIASES[k] ?? k;
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** A header without a year belongs to the year that puts it nearest to today (Dec → Jan rolls over). */
function nightOf(month: number, day: number, today: string): string | null {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return null;
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const year = month - m > 6 ? y - 1 : m - month > 6 ? y + 1 : y;
  return `${year}-${pad(month)}-${pad(day)}`;
}
/** "12-11" (availability tab, month-day) */
const availNight = (h: string, today: string) => {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(h.trim());
  return m ? nightOf(Number(m[1]), Number(m[2]), today) : null;
};
/** "11/12/2026" (Daily ARR, day/month/year) */
const priceNight = (h: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(h.trim());
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31 ? `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}` : null;
};
/** "11.Dec" (Daily Booked, day.month) */
const soldNight = (h: string, today: string) => {
  const m = /^(\d{1,2})\.\s*([A-Za-z]{3})/.exec(h.trim());
  const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
  return m && month ? nightOf(month, Number(m[1]), today) : null;
};

/** Property rows only: a city summary row carries a number where the city should be. */
const isPropertyRow = (r: string[]) => !!r[0]?.trim() && !!r[1]?.trim() && num(r[1]) == null;

function fill(out: RoomStatus, rows: string[][], nightOfHeader: (h: string) => string | null, field: keyof RoomCounts) {
  const cols = (rows[0] ?? []).map(h => nightOfHeader(String(h)));
  for (const r of rows.slice(1)) {
    if (!Array.isArray(r) || !isPropertyRow(r)) continue;
    const key = propertyKey(r[0]);
    cols.forEach((night, i) => {
      const v = night ? num(r[i]) : null;
      if (!night || v == null || v < 0) return;
      let inner = out.get(key);
      if (!inner) { inner = new Map(); out.set(key, inner); }
      const cell = inner.get(night) ?? { available: null, sold: null, price: null };
      if (cell[field] == null) cell[field] = v;   // first row for a building wins
      inner.set(night, cell);
    });
  }
}

export function parseRoomStatus(tables: { available?: string[][]; sold?: string[][]; price?: string[][] }, today: string): RoomStatus {
  const out: RoomStatus = new Map();
  fill(out, tables.available ?? [], h => availNight(h, today), 'available');
  fill(out, tables.sold ?? [], h => soldNight(h, today), 'sold');
  fill(out, tables.price ?? [], h => priceNight(h), 'price');
  return out;
}

export interface RoomsNight {
  /** available + sold, when both are known */
  total: number | null;
  available: number | null;
  sold: number | null;
  /** The average price rooms last sold at: this night's, else the latest earlier night with one. */
  lastPrice: number | null;
  /** The night lastPrice is from (equals the asked night when it sold that night). */
  lastPriceNight: string | null;
}

/** Our rooms for one property on one night, or null when the sheet has nothing for that night. */
export function roomsFor(data: RoomStatus, property: string, night: string): RoomsNight | null {
  const nights = data.get(propertyKey(property));
  const c = nights?.get(night);
  if (!c || (c.available == null && c.sold == null)) return null;
  let lastPriceNight: string | null = c.price != null && c.price > 0 ? night : null;
  if (!lastPriceNight && nights) {
    for (const [n, v] of nights) if (n < night && v.price != null && v.price > 0 && (!lastPriceNight || n > lastPriceNight)) lastPriceNight = n;
  }
  return {
    total: c.available != null && c.sold != null ? c.available + c.sold : null,
    available: c.available,
    sold: c.sold,
    lastPrice: lastPriceNight ? nights!.get(lastPriceNight)!.price : null,
    lastPriceNight
  };
}

/** "₹1,421" (whole rupees); "—" when there is no price. */
export const formatInr = (v: number | null) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
