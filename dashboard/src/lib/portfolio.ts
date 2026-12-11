/**
 * The Housr properties this dashboard shows (11 Dec 2026). Every one has a comp set, and every data
 * loader (prices, properties, reviews, comp sets) drops rows for any other property, so a new or
 * old row in the sheet never shows up by accident. To show another property, add it here.
 */
export const TRACKED_PROPERTIES = [
  'Housr Wakad',
  'Housr 78 Madhapur',
  'HSR-1',
  'Housr 38 Kondapur',
  'Housr Coliving South City-I',
  'Housr Sector 42',
  'Housr Q City',
  'Vizag',
  'Housr Phase 1',
  'Housr 38 Medanta',
  'Housr 36 Coliving',
  'Housr 49 Spaze IT',
  'Housr 50 Sia Life',
  'Housr 46 M2K Corp',
  'Housr Homes South City 1'
] as const;

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const TRACKED = new Set(TRACKED_PROPERTIES.map(norm));

/** Is this one of the dashboard's properties? Ignores case, spaces and punctuation. */
export function isTrackedProperty(name: unknown): boolean {
  return typeof name === 'string' && TRACKED.has(norm(name));
}

/** Only the rows that belong to a tracked property. */
export function onlyTracked<T>(rows: T[], nameOf: (row: T) => unknown): T[] {
  return rows.filter(row => isTrackedProperty(nameOf(row)));
}

/** Each property's city, as given with the list (11 Dec 2026). */
const CITY_OF: Record<string, string> = {
  'Housr Wakad': 'Pune',
  'Housr 78 Madhapur': 'Hyderabad',
  'HSR-1': 'Bangalore',
  'Housr 38 Kondapur': 'Hyderabad',
  'Housr Coliving South City-I': 'Gurugram',
  'Housr Sector 42': 'Gurugram',
  'Housr Q City': 'Hyderabad',
  'Vizag': 'Vizag',
  'Housr Phase 1': 'Gurugram',
  'Housr 38 Medanta': 'Gurugram',
  'Housr 36 Coliving': 'Bangalore',
  'Housr 49 Spaze IT': 'Gurugram',
  'Housr 50 Sia Life': 'Hyderabad',
  'Housr 46 M2K Corp': 'Gurugram',
  'Housr Homes South City 1': 'Gurugram'
};
const CITY_BY_KEY = new Map(Object.entries(CITY_OF).map(([name, city]) => [norm(name), city]));

/** The cities in the city filter, A to Z. */
export const CITIES: string[] = [...new Set(Object.values(CITY_OF))].sort();

/** One spelling per city ("Gurgaon" → "Gurugram", "Bengaluru" → "Bangalore", "Visakhapatnam" → "Vizag"). */
export function canonicalCity(city: unknown): string {
  const c = typeof city === 'string' ? city.trim().toLowerCase() : '';
  if (!c) return '';
  if (c.startsWith('gurgaon') || c.startsWith('gurugram')) return 'Gurugram';
  if (c.startsWith('bengaluru') || c.startsWith('bangalore')) return 'Bangalore';
  if (c.startsWith('visakhapatnam') || c.startsWith('vizag')) return 'Vizag';
  return CITIES.find(x => x.toLowerCase() === c) ?? (typeof city === 'string' ? city.trim() : '');
}

/** The city of a property: from the list above for our properties, otherwise the row's own city. */
export function cityOfProperty(name: unknown, rowCity?: unknown): string {
  return (typeof name === 'string' && CITY_BY_KEY.get(norm(name))) || canonicalCity(rowCity);
}

const ORDER = new Map(TRACKED_PROPERTIES.map((name, i) => [norm(name), i]));
/** Sorts by the order of the list above (any other name last, A to Z). */
export function byPortfolioOrder(a: string, b: string): number {
  const ia = ORDER.get(norm(a)) ?? Number.MAX_SAFE_INTEGER;
  const ib = ORDER.get(norm(b)) ?? Number.MAX_SAFE_INTEGER;
  return ia - ib || a.localeCompare(b);
}
