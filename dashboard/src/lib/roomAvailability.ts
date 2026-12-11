// Our rooms still empty per property per night, from the "Daily Availability SS Rooms" tab of the
// short-stay bookings sheet. The backend reads it (signed-in users only) and sends the rows as the
// sheet shows them: a header row "Property, City, Total, Rates, 12-11, 12-12, …" (month-day), then
// one row per property. Nothing else from the bookings sheet is loaded.

/** key(property) → night (YYYY-MM-DD) → rooms still empty */
export type RoomAvailability = Map<string, Map<string, number>>;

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

/** A month-day header belongs to the year that puts it nearest to today (Dec → Jan rolls over). */
function nightOf(month: number, day: number, today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const year = month - m > 6 ? y - 1 : m - month > 6 ? y + 1 : y;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Property rows only: a city summary row carries a number where the city should be. */
const isPropertyRow = (r: string[]) => !!r[0]?.trim() && !!r[1]?.trim() && num(r[1]) == null;

export function parseRoomAvailability(rows: string[][], today: string): RoomAvailability {
  const out: RoomAvailability = new Map();
  const cols = (rows[0] ?? []).map((h) => {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(h).trim());
    if (!m) return null;
    const month = Number(m[1]);
    const day = Number(m[2]);
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? nightOf(month, day, today) : null;
  });
  for (const r of rows.slice(1)) {
    if (!Array.isArray(r) || !isPropertyRow(r)) continue;
    const key = propertyKey(r[0]);
    let inner = out.get(key);
    cols.forEach((night, i) => {
      const v = night ? num(r[i]) : null;
      if (!night || v == null || v < 0) return;
      if (!inner) { inner = new Map(); out.set(key, inner); }
      if (!inner.has(night)) inner.set(night, v);
    });
  }
  return out;
}

/** Rooms still empty for one property on one night, or null when the sheet has no figure. */
export function roomsAvailable(data: RoomAvailability, property: string, night: string): number | null {
  return data.get(propertyKey(property))?.get(night) ?? null;
}
