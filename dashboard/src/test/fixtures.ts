// Deterministic API fixtures, shaped exactly like the backend responses (snake_case from Apps Script).
import { vi } from 'vitest';
import { addDays } from '../lib/stayDate';
import type { PricingRecord } from '../types/pricing';

/** 13:30 IST on Tue 8 Dec 2026. */
export const NOW = new Date('2026-12-08T08:00:00.000Z');
export const TODAY = '2026-12-08';

let tick = 0;
/**
 * Freeze Date only (timers stay real, so Testing Library waits still work).
 * The default moves 10 s further on each call so the 5-second shared pricing request
 * (sheetsApi) never leaks from one test into the next; it stays 8 Dec IST afternoon.
 */
export function freezeDate(at?: Date) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at ?? new Date(NOW.getTime() + (tick++ % 300) * 10_000));
}

type Site = 'housr' | 'makemytrip' | 'goibibo';
export interface ApiPricingRow {
  captured_at: string; checkin: string; checkout: string; property: string; city: string; site: Site;
  plan?: string; listed?: number | null; property_discount?: number | null; after_discount?: number | null;
  coupon_name?: string; coupon_amount?: number | null; taxes?: number | null; final?: number | null;
  computed_total?: number | null; mismatch?: string; sold_out: string; logged_in?: string;
}

function row(checkin: string, property: string, city: string, site: Site, final: number | null, sold = 'NO', extra: Partial<ApiPricingRow> = {}): ApiPricingRow {
  return {
    captured_at: `${TODAY} 13:00:00`,
    checkin,
    checkout: addDays(checkin, 1),
    property,
    city,
    site,
    plan: 'Room only',
    listed: final === null ? null : final + 200,
    property_discount: 100,
    after_discount: final === null ? null : final - 100,
    coupon_name: '',
    coupon_amount: null,
    taxes: final === null ? null : 100,
    final,
    computed_total: final,
    mismatch: 'NO',
    sold_out: sold,
    logged_in: 'NO',
    ...extra
  };
}

export function pricingRows(today = TODAY): ApiPricingRow[] {
  const y = addDays(today, -1);
  return [
    // Tonight
    row(today, 'Housr Wakad', 'Pune', 'housr', 2500, 'NO', { captured_at: `${today} 09:00:00` }), // older capture, must lose
    row(today, 'Housr Wakad', 'Pune', 'housr', 2000),
    row(today, 'Housr Wakad', 'Pune', 'makemytrip', 2200),
    row(today, 'Housr Wakad', 'Pune', 'goibibo', 2100, 'NO', { coupon_name: 'GOSTAY', coupon_amount: 150 }),
    row(today, 'Housr Banjara', 'Hyderabad', 'housr', 3150),
    row(today, 'Housr Banjara', 'Hyderabad', 'makemytrip', 3000),
    row(today, 'Housr Banjara', 'Hyderabad', 'goibibo', 2500, 'YES', { listed: 2800 }),
    row(today, 'Housr Koramangala', 'Bengaluru', 'housr', 4000),
    row(today, 'Housr Koramangala', 'Bengaluru', 'makemytrip', 3000, 'NO', { mismatch: 'YES' }),
    row(today, 'Housr Koramangala', 'Bengaluru', 'goibibo', 3200),
    row(today, 'Housr Vizag', 'Vizag', 'housr', null, 'YES', { listed: 1800 }),
    row(today, 'Housr Vizag', 'Vizag', 'makemytrip', 1500),
    row(today, 'Housr Gachibowli', 'Hyderabad', 'housr', 9000),
    // Last night
    row(y, 'Housr Wakad', 'Pune', 'housr', 1900, 'NO', { captured_at: `${y} 13:00:00` }),
    row(y, 'Housr Wakad', 'Pune', 'makemytrip', 2000, 'NO', { captured_at: `${y} 13:00:00` }),
    row(y, 'Housr Koramangala', 'Bengaluru', 'goibibo', 3100, '', { captured_at: `${y} 13:00:00` }),
    // A week ago
    row(addDays(today, -7), 'Housr Banjara', 'Hyderabad', 'housr', 3000, 'NO', { captured_at: `${addDays(today, -7)} 13:00:00` }),
    row(addDays(today, -7), 'Housr Banjara', 'Hyderabad', 'goibibo', 2900, 'NO', { captured_at: `${addDays(today, -7)} 13:00:00` }),
    // Future stay
    row(addDays(today, 2), 'Housr Wakad', 'Pune', 'housr', 2100),
    row(addDays(today, 2), 'Housr Wakad', 'Pune', 'makemytrip', 2300)
  ];
}

export interface ApiProperty {
  property_id: string; property_name: string; city: string; is_active: boolean | string;
  housr_url?: string | null; makemytrip_url?: string | null; goibibo_url?: string | null;
  created_at?: string; updated_at?: string;
}

export function propertyRows(): ApiProperty[] {
  return [
    {
      property_id: 'P1', property_name: 'Housr Wakad', city: 'Pune', is_active: true,
      housr_url: 'https://housrstays.com/wakad', makemytrip_url: 'https://www.makemytrip.com/hotels/wakad', goibibo_url: 'https://www.goibibo.com/hotels/wakad',
      created_at: '2026-11-01T04:30:00.000Z', updated_at: '2026-12-01 10:15'
    },
    { property_id: 'P2', property_name: 'Housr Banjara', city: 'Hyderabad', is_active: true, housr_url: 'https://housrstays.com/banjara' },
    { property_id: 'P3', property_name: 'Housr Koramangala', city: 'Bengaluru', is_active: 'TRUE' },
    { property_id: 'P4', property_name: 'Housr Vizag', city: 'Vizag', is_active: 'yes', makemytrip_url: 'https://www.makemytrip.com/hotels/vizag' },
    { property_id: 'P5', property_name: 'Housr Gachibowli', city: 'Hyderabad', is_active: false }
  ];
}

export const XSS = '<img src=x onerror=alert(1)>';

export function reviewSnapshots(today = TODAY) {
  return [
    {
      property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 4.2, scale: 5, label: 'Very Good',
      ratings_count: 765, reviews_count: null, updated_at: `${today}T07:40:00.000Z`,
      reviews: [{ rating: 5, title: 'Great', text: 'Lovely stay', author: 'Asha', traveller: 'Couple', when: '26 Nov 2026' }]
    },
    {
      property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.1, scale: 5, label: '',
      ratings_count: 401, reviews_count: 127, updated_at: `${today}T07:40:00.000Z`,
      reviews: [
        { rating: 1, title: '<b>bad</b>', text: XSS, author: 'Ravi', traveller: 'Solo', when: 'Dec 2026' },
        { rating: 3, title: '', text: '', author: '', traveller: '', when: '' }
      ]
    },
    { property: 'Housr Banjara', city: 'Hyderabad', site: 'goibibo', rating: null, scale: 5, label: '', ratings_count: null, reviews_count: null, updated_at: '', reviews: [] },
    // Google: the star rating only (the extension saves no Google reviews).
    { property: 'Housr Wakad', city: 'Pune', site: 'google', rating: 3.8, scale: 5, label: '', ratings_count: 602, reviews_count: null, updated_at: `${today}T08:10:00.000Z`, reviews: [] },
    { property: 'Bad row', site: 'amazon' }
  ];
}

export function reviewLog(today = TODAY) {
  return [
    { review_id: 'go-1', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 4, title: 'Nice', text: 'Clean rooms', author: 'Meera', traveller: 'Couple', stay_label: '26 Nov 2026', stay_date: addDays(today, -12), stay_precision: 'day', first_seen: `${today}T07:40:00.000Z`, last_seen: `${today}T07:40:00.000Z` },
    { review_id: 'go-2', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 1, title: 'Noisy', text: XSS, author: 'Ravi', traveller: 'Solo', stay_label: '2 Dec 2026', stay_date: addDays(today, -6), stay_precision: 'day', first_seen: `${today}T07:40:00.000Z`, last_seen: `${today}T07:40:00.000Z` },
    { review_id: 'ma-3', property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 5, title: 'Superb', text: 'Loved it', author: 'Asha', traveller: 'Family', stay_label: 'Dec 2026', stay_date: `${today.slice(0, 7)}-01`, stay_precision: 'month', first_seen: `${today}T07:40:00.000Z`, last_seen: `${today}T07:40:00.000Z` },
    { review_id: 'go-4', property: 'Housr Vizag', city: 'Vizag', site: 'goibibo', rating: 2, title: '', text: 'Average', author: 'Kiran', traveller: '', stay_label: '', stay_date: '', first_seen: `${addDays(today, -3)}T07:40:00.000Z`, last_seen: `${today}T07:40:00.000Z` },
    { review_id: 'ma-5', property: 'Housr Banjara', city: 'Hyderabad', site: 'makemytrip', rating: 4, title: 'Good', text: 'Friendly staff', author: 'Sana', traveller: 'Business', stay_label: '', stay_date: addDays(today, -2), stay_precision: 'day', first_seen: `${today}T07:40:00.000Z`, last_seen: `${today}T07:40:00.000Z` }
  ];
}

export function ratingHistory(today = TODAY) {
  const at = (day: string) => `${day}T04:40:00.000Z`;
  return [
    { captured_at: at(addDays(today, -40)), property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.6, ratings_count: 380, reviews_count: 118 },
    { captured_at: at(addDays(today, -8)), property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.7, ratings_count: 390, reviews_count: 120 },
    { captured_at: at(today), property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.8, ratings_count: 401, reviews_count: 127 },
    { captured_at: at(addDays(today, -8)), property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 4.1, ratings_count: 750, reviews_count: null },
    { captured_at: at(today), property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 4.2, ratings_count: 765, reviews_count: null },
    { captured_at: at(today), property: 'Housr Vizag', city: 'Vizag', site: 'goibibo', rating: 3.7, ratings_count: 82, reviews_count: 22 },
    { captured_at: at(addDays(today, -5)), property: 'Housr Banjara', city: 'Hyderabad', site: 'makemytrip', rating: 4.0, ratings_count: 200, reviews_count: null },
    { captured_at: at(today), property: 'Housr Banjara', city: 'Hyderabad', site: 'makemytrip', rating: 4.1, ratings_count: 210, reviews_count: null }
  ];
}

/** camelCase PricingRecord list (what sheetsApi returns), for pure-function tests. */
export function pricingRecords(today = TODAY): PricingRecord[] {
  return pricingRows(today).map(r => ({
    capturedAt: r.captured_at,
    checkin: r.checkin,
    checkout: r.checkout,
    property: r.property,
    city: r.city,
    site: r.site,
    plan: r.plan,
    listed: r.listed ?? undefined,
    propertyDiscount: r.property_discount ?? undefined,
    afterDiscount: r.after_discount ?? undefined,
    couponName: r.coupon_name,
    couponAmount: r.coupon_amount ?? undefined,
    taxes: r.taxes ?? undefined,
    final: r.final ?? undefined,
    computedTotal: r.computed_total ?? undefined,
    mismatch: r.mismatch,
    soldOut: r.sold_out === 'YES' ? 'YES' : r.sold_out === 'NO' ? 'NO' : 'UNKNOWN',
    loggedIn: r.logged_in
  }));
}

/** Standard happy-path API for a signed-in dashboard. */
export function standardApi(today = TODAY) {
  return {
    'GET /api/auth/me': { user_id: 'housr-admin', created_at: 1 },
    'GET /api/pricing': pricingRows(today),
    'GET /api/properties': propertyRows(),
    'GET /api/reviews': reviewSnapshots(today),
    'GET /api/reviews/log': reviewLog(today),
    'GET /api/ratings/history': ratingHistory(today)
  };
}
