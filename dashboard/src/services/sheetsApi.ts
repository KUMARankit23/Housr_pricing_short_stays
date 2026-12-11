/**
 * Housr Pricing Dashboard - Google Sheets API Service (Phase 2B)
 * 
 * This service communicates ONLY with the backend proxy server.
 * The backend stores and uses the Apps Script TOKEN.
 * The frontend NEVER touches the TOKEN or Apps Script directly.
 */

import { PricingRecord, PropertyPricing } from '../types/pricing';
import { Property } from '../types/property';
import { apiFetch, apiGetShared, readPersisted } from './api';
import { isTrackedProperty } from '../lib/portfolio';

function normalizeSoldOut(value: unknown): PricingRecord['soldOut'] {
  const status = String(value ?? '').trim().toUpperCase();
  if (status === 'YES') return 'YES';
  if (status === 'NO') return 'NO';
  return 'UNKNOWN';
}

function nullableString(value: unknown): string | null | undefined {
  if (typeof value === 'string' || value === null) return value;
  return undefined;
}

function nullableIdentifier(value: unknown): string | number | null | undefined {
  if (typeof value === 'string' || typeof value === 'number' || value === null) return value;
  return undefined;
}

// ============================================================================
// ERROR HANDLING
// ============================================================================

class APIError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
    this.name = 'APIError';
  }
}

async function handleResponse(response: Response) {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new APIError(
      error.error || `API error: ${response.statusText}`,
      response.status
    );
  }
  return response.json();
}

// ============================================================================
// PRICING RECORDS
// ============================================================================

/**
 * Fetch all pricing records from Real Google Sheets (via backend proxy)
 * 
 * @returns Array of pricing records
 */
// Several components ask for the full pricing list at once; share one request for a few seconds.
let pricingCache: { at: number; promise: Promise<PricingRecord[]> } | null = null;
const PRICING_CACHE_MS = 15_000;
/** Forget the shared pricing request (tests; anything that must not see another session's rows). */
export function clearPricingCache(): void { pricingCache = null; }
// The Apps Script returns 1000 rows unless told otherwise; the backend accepts 1–10000.
const PRICING_ROW_LIMIT = 10_000;

async function getPricingRecords(filters?: {
  property?: string;
  city?: string;
  site?: 'housr' | 'makemytrip' | 'goibibo';
  fromDate?: string;
  toDate?: string;
}, { fresh = false }: { fresh?: boolean } = {}): Promise<PricingRecord[]> {
  const unfiltered = !filters || Object.values(filters).every(value => !value);
  if (unfiltered) {
    if (!fresh && pricingCache && Date.now() - pricingCache.at < PRICING_CACHE_MS) return pricingCache.promise;
    const promise = fetchPricingRecords({ limit: PRICING_ROW_LIMIT }, { fresh, persist: true });
    pricingCache = { at: Date.now(), promise };
    promise.catch(() => { pricingCache = null; });
    return promise;
  }
  return fetchPricingRecords(filters);
}

/** The full pricing list (what every page uses). Saved in the browser for an instant next visit. */
export const PRICING_PATH = `/pricing?limit=${PRICING_ROW_LIMIT}`;

/** Transform from snake_case (Apps Script) to camelCase (React). */
function parsePricing(data: unknown): PricingRecord[] {
  if (!Array.isArray(data)) throw new APIError('Invalid pricing response.');
  // Only the dashboard's properties (lib/portfolio).
  return data.filter((record: any) => isTrackedProperty(record?.property)).map((record: any) => ({
    capturedAt: record.captured_at,
    checkin: record.checkin,
    checkout: record.checkout,
    property: record.property,
    city: record.city,
    site: record.site,
    plan: record.plan,
    listed: record.listed,
    propertyDiscount: record.property_discount,
    afterDiscount: record.after_discount,
    couponName: record.coupon_name,
    couponAmount: record.coupon_amount,
    taxes: record.taxes,
    final: record.final,
    computedTotal: record.computed_total,
    mismatch: record.mismatch,
    soldOut: normalizeSoldOut(record.sold_out),
    loggedIn: record.logged_in
  } as PricingRecord));
}

async function fetchPricingRecords(filters?: {
  property?: string;
  city?: string;
  site?: 'housr' | 'makemytrip' | 'goibibo';
  fromDate?: string;
  toDate?: string;
  limit?: number;
}, { fresh = false, persist = false }: { fresh?: boolean; persist?: boolean } = {}): Promise<PricingRecord[]> {
  try {
    // Build query parameters
    const params = new URLSearchParams();
    if (filters?.property) params.append('property', filters.property);
    if (filters?.city) params.append('city', filters.city);
    if (filters?.site) params.append('site', filters.site);
    if (filters?.fromDate) params.append('fromDate', filters.fromDate);
    if (filters?.toDate) params.append('toDate', filters.toDate);
    if (filters?.limit) params.append('limit', String(filters.limit));

    const path = `/pricing${params.toString() ? `?${params}` : ''}`;
    const response = await (persist ? apiGetShared(path, { fresh, persist }) : apiFetch(path));
    return parsePricing(await handleResponse(response));
  } catch (err) {
    console.error('Error fetching pricing records:', err);
    throw err;
  }
}

// ============================================================================
// PROPERTIES
// ============================================================================

/** Property_Master rows from Apps Script format to React format. */
function parseProperties(data: unknown): Property[] {
  if (!Array.isArray(data)) {
    throw new APIError('Invalid properties response.');
  }

  return data.map((value: unknown) => {
    const prop = typeof value === 'object' && value !== null
      ? value as Record<string, unknown>
      : {};
    const activeValue = prop.is_active;
    const active = typeof activeValue === 'boolean'
      ? activeValue
      : typeof activeValue === 'string' && ['true', 'yes', '1'].includes(activeValue.trim().toLowerCase())
        ? true
        : typeof activeValue === 'string' && ['false', 'no', '0'].includes(activeValue.trim().toLowerCase())
          ? false
          : null;

    return {
      id: String(prop.property_id ?? ''),
      name: String(prop.property_name ?? ''),
      city: String(prop.city ?? ''),
      active,
      housrUrl: nullableString(prop.housr_url),
      mmtUrl: nullableString(prop.makemytrip_url),
      goibiboUrl: nullableString(prop.goibibo_url),
      housrPropertyId: nullableIdentifier(prop.housr_property_id),
      makemytripId: nullableIdentifier(prop.makemytrip_id),
      goibiboId: nullableIdentifier(prop.goibibo_id),
      createdAt: nullableString(prop.created_at),
      updatedAt: nullableString(prop.updated_at),
      notes: nullableString(prop.notes)
    } satisfies Property;
  }).filter(property => isTrackedProperty(property.name));   // only the dashboard's properties (lib/portfolio)
}

/** Pricing / properties last saved in this browser (shown at once while fresh data loads), or null. */
function cachedPricingRecords(): { data: PricingRecord[]; at: number } | null {
  const saved = readPersisted(PRICING_PATH);
  try { return saved ? { data: parsePricing(saved.json), at: saved.at } : null; } catch { return null; }
}
function cachedProperties(): { data: Property[]; at: number } | null {
  const saved = readPersisted('/properties');
  try { return saved ? { data: parseProperties(saved.json), at: saved.at } : null; } catch { return null; }
}

/**
 * Fetch all properties from Property_Master sheet
 * 
 * @returns Array of properties with metadata
 */
async function getProperties({ fresh = false }: { fresh?: boolean } = {}): Promise<Property[]> {
  try {
    const response = await apiGetShared('/properties', { fresh, persist: true });
    return parseProperties(await handleResponse(response));
  } catch (err) {
    console.error('Error fetching properties:', err);
    throw err;
  }
}

/**
 * Get latest pricing snapshot for each property
 * This aggregates the latest prices by property and date
 * 
 * @returns Array of property pricing snapshots
 */
async function getLatestPropertyPricing(): Promise<PropertyPricing[]> {
  try {
    // Fetch all pricing records
    const records = await getPricingRecords();
    
    // Group by: property + checkin date + city
    const grouped = new Map<string, PricingRecord[]>();
    
    records.forEach(record => {
      const key = `${record.property}|${record.checkin}|${record.city}`;
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key)!.push(record);
    });

    // Transform grouped data to PropertyPricing format
    const result: PropertyPricing[] = [];
    
    grouped.forEach((records, key) => {
      const [property, checkin, city] = key.split('|');
      
      const pricing: PropertyPricing = {
        property,
        city,
        checkin,
        checkout: records[0].checkout || '',
        updated: new Date().toISOString(),
        housr: undefined,
        makemytrip: undefined,
        goibibo: undefined
      };

      // Find latest record for each OTA
      const byOta = new Map<string, PricingRecord>();
      records.forEach(r => {
        if (!byOta.has(r.site) || r.capturedAt > byOta.get(r.site)!.capturedAt) {
          byOta.set(r.site, r);
        }
      });

      // Transform OTA records
      byOta.forEach((record, site) => {
        const otaPrice = {
          listed: record.listed,
          afterDiscount: record.afterDiscount,
          couponAmount: record.couponAmount,
          taxes: record.taxes,
          final: record.final,
          status: record.soldOut === 'YES'
            ? 'sold_out' as const
            : record.soldOut === 'NO'
              ? 'available' as const
              : 'unknown' as const
        };

        if (site === 'housr') pricing.housr = otaPrice;
        else if (site === 'makemytrip') pricing.makemytrip = otaPrice;
        else if (site === 'goibibo') pricing.goibibo = otaPrice;
      });

      result.push(pricing);
    });

    return result;
  } catch (err) {
    console.error('Error fetching latest property pricing:', err);
    throw err;
  }
}

/**
 * Get pricing trends for a specific property and OTA
 * 
 * @param property Property name
 * @param site OTA site (housr, makemytrip, goibibo)
 * @returns Trend data with daily aggregates
 */
async function getPricingTrends(property: string, site: 'housr' | 'makemytrip' | 'goibibo') {
  try {
    const params = new URLSearchParams({
      property,
      site
    });

    const response = await apiFetch(`/trends?${params}`);
    const data = await handleResponse(response);

    return data;
  } catch (err) {
    console.error('Error fetching pricing trends:', err);
    throw err;
  }
}

// ============================================================================
// PROPERTY MANAGEMENT (Phase 2C Placeholders)
// ============================================================================

/**
 * Add a new property (Phase 2C)
 */
async function addProperty(_property: Property): Promise<{ ok: boolean; message: string }> {
  // Phase 2C feature - placeholder
  return {
    ok: false,
    message: 'Property creation will be available in Phase 2C'
  };
}

/**
 * Update property metadata (Phase 2C)
 */
async function updateProperty(_id: string, _updates: Partial<Property>): Promise<{ ok: boolean; message: string }> {
  // Phase 2C feature - placeholder
  return {
    ok: false,
    message: 'Property updates will be available in Phase 2C'
  };
}

/**
 * Delete a property (Phase 2C)
 */
async function deleteProperty(_id: string): Promise<{ ok: boolean; message: string }> {
  // Phase 2C feature - placeholder
  return {
    ok: false,
    message: 'Property deletion will be available in Phase 2C'
  };
}

// ============================================================================
// EXPORT API
// ============================================================================

export const sheetsApi = {
  getPricingRecords,
  getProperties,
  cachedPricingRecords,
  cachedProperties,
  getLatestPropertyPricing,
  getPricingTrends,
  addProperty,
  updateProperty,
  deleteProperty,
  // Export error class for handling
  APIError
};

export type { APIError };
