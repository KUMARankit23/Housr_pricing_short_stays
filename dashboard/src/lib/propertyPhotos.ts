/**
 * Cover photo of each Housr property, as published on housrstays.com (Housr's own image store),
 * saved under public/brand/properties/<file>.webp. Keys are property names as used in the
 * Property list and comp sets, compared without case, spaces or punctuation.
 * Housr Phase 1 and Housr 50 Sia Life have no housrstays.com photo; theirs is the room photo from
 * Housr's own booking page (letsbook.me/booking/housrphase1, /housr50coliving).
 * Properties with no photo at all show initials.
 */
const PHOTOS: Record<string, string> = {
  'Housr Q City': 'housr-q-city',
  'Housr Wakad': 'housr-wakad',
  'Housr 78 Madhapur': 'housr-78-madhapur',
  'Housr Sector 42': 'housr-sector-42',
  'Housr 38 Kondapur': 'housr-38-kondapur',
  'Housr Coliving South City-I': 'housr-coliving-south-city-1',
  'Vizag': 'housr-rushikonda',
  'Housr 49 Spaze IT': 'housr-49-spaze-it',
  'HSR-1': 'housr-hsr-1',
  'Housr 38 Medanta': 'housr-38-medanta',
  'Housr 36 Coliving': 'housr-36-coliving',
  'Housr 45 Veriezon': 'housr-45-veriezon',
  'Housr 47 SS Plaza': 'housr-47-ss-plaza',
  'Housr Malibu Town': 'housr-malibu-town',
  'Housr Homes 28 Mega Mall': 'housr-homes-28-mega-mall',
  'Housr 24 Koramangala': 'housr-24-koramangala',
  'Housr Benson': 'housr-benson',
  'Housr Garrett': 'housr-garrett',
  'Housr Karen': 'housr-karen',
  'Housr 43 DLF Gachibowli': 'housr-43-dlf-gachibowli',
  'Housr 46 M2K Corp': 'housr-46-m2k-corp',
  'Housr Homes South City 1': 'housr-homes-south-city-1',
  'Housr Phase 1': 'housr-phase-1',
  'Housr 50 Sia Life': 'housr-50-sia-life'
};

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Other names the same building goes by in the sheets. */
const ALIASES: Record<string, string> = { 'M2K Corp': 'housr-46-m2k-corp', 'Homes South City 1': 'housr-homes-south-city-1' };
const BY_KEY = new Map([...Object.entries(PHOTOS), ...Object.entries(ALIASES)].map(([name, file]) => [norm(name), file]));

/** Public URL of the property's cover photo, or null when Housr has not published one. */
export function propertyPhoto(name: string | null | undefined): string | null {
  if (!name) return null;
  const key = norm(name);
  const file = BY_KEY.get(key) ?? BY_KEY.get(key.replace(/^housr/, '')) ?? BY_KEY.get(`housr${key}`);
  return file ? `/brand/properties/${file}.webp` : null;
}

/** Up to two initials for the fallback tile: "Housr 78 Madhapur" → "78", "HSR-1" → "HS". */
export function propertyInitials(name: string): string {
  const words = name.replace(/^housr\s+/i, '').split(/[\s-]+/).filter(Boolean);
  if (!words.length) return 'H';
  if (/^\d+$/.test(words[0])) return words[0].slice(0, 2);
  return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() : words[0].slice(0, 2).toUpperCase();
}

export const PROPERTY_PHOTO_FILES = Object.values(PHOTOS);
