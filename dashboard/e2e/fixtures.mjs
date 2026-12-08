// Fake Apps Script data for the E2E run, shaped like the real sheet output.
// Dates are relative to "today" in India time so the dashboard's Tonight view always has data.

export function todayIST(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function istDay(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)) return value.slice(0, 10);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : todayIST(d);
}

/** Monday-based week start, same rule as src/lib/periods.ts. */
export function weekStart(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDays(ymd, -weekday);
}

export function weeksBetween(from, to) {
  const out = [];
  for (let cur = weekStart(from); cur <= weekStart(to); cur = addDays(cur, 7)) out.push(cur);
  return out;
}

function row(today, checkin, property, city, site, final, sold = 'NO', extra = {}) {
  return {
    captured_at: `${today} 13:00:00`, checkin, checkout: addDays(checkin, 1), property, city, site, plan: 'Room only',
    listed: final === null ? null : final + 200, property_discount: 100, after_discount: final === null ? null : final - 100,
    coupon_name: '', coupon_amount: null, taxes: final === null ? null : 100, final, computed_total: final,
    mismatch: 'NO', sold_out: sold, logged_in: 'NO', ...extra
  };
}

export function pricingRows(today) {
  const y = addDays(today, -1);
  const w = addDays(today, -7);
  return [
    row(today, today, 'Housr Wakad', 'Pune', 'housr', 2500, 'NO', { captured_at: `${today} 09:00:00` }),
    row(today, today, 'Housr Wakad', 'Pune', 'housr', 2000),
    row(today, today, 'Housr Wakad', 'Pune', 'makemytrip', 2200),
    row(today, today, 'Housr Wakad', 'Pune', 'goibibo', 2100, 'NO', { coupon_name: 'GOSTAY', coupon_amount: 150 }),
    row(today, today, 'Housr Banjara', 'Hyderabad', 'housr', 3150),
    row(today, today, 'Housr Banjara', 'Hyderabad', 'makemytrip', 3000),
    row(today, today, 'Housr Banjara', 'Hyderabad', 'goibibo', 2500, 'YES', { listed: 2800 }),
    row(today, today, 'Housr Koramangala', 'Bengaluru', 'housr', 4000),
    row(today, today, 'Housr Koramangala', 'Bengaluru', 'makemytrip', 3000, 'NO', { mismatch: 'YES' }),
    row(today, today, 'Housr Koramangala', 'Bengaluru', 'goibibo', 3200),
    row(today, today, 'Housr Vizag', 'Vizag', 'housr', null, 'YES', { listed: 1800 }),
    row(today, today, 'Housr Vizag', 'Vizag', 'makemytrip', 1500),
    row(today, today, 'Housr Gachibowli', 'Hyderabad', 'housr', 9000),
    row(today, y, 'Housr Wakad', 'Pune', 'housr', 1900, 'NO', { captured_at: `${y} 13:00:00` }),
    row(today, y, 'Housr Wakad', 'Pune', 'makemytrip', 2000, 'NO', { captured_at: `${y} 13:00:00` }),
    row(today, y, 'Housr Koramangala', 'Bengaluru', 'goibibo', 3100, '', { captured_at: `${y} 13:00:00` }),
    row(today, w, 'Housr Banjara', 'Hyderabad', 'housr', 3000, 'NO', { captured_at: `${w} 13:00:00` }),
    row(today, w, 'Housr Banjara', 'Hyderabad', 'goibibo', 2900, 'NO', { captured_at: `${w} 13:00:00` }),
    row(today, addDays(today, 2), 'Housr Wakad', 'Pune', 'housr', 2100),
    row(today, addDays(today, 2), 'Housr Wakad', 'Pune', 'makemytrip', 2300)
  ];
}

export function propertyRows() {
  return [
    {
      property_id: 'P1', property_name: 'Housr Wakad', city: 'Pune', is_active: true,
      housr_url: 'https://housrstays.com/wakad', makemytrip_url: 'https://www.makemytrip.com/hotels/wakad', goibibo_url: 'https://www.goibibo.com/hotels/wakad',
      created_at: '2026-11-01T04:30:00.000Z', updated_at: '2026-12-01 10:15'
    },
    { property_id: 'P2', property_name: 'Housr Banjara', city: 'Hyderabad', is_active: true, housr_url: 'https://housrstays.com/banjara', makemytrip_url: '', goibibo_url: '' },
    { property_id: 'P3', property_name: 'Housr Koramangala', city: 'Bengaluru', is_active: 'TRUE', housr_url: '', makemytrip_url: '', goibibo_url: '' },
    { property_id: 'P4', property_name: 'Housr Vizag', city: 'Vizag', is_active: 'yes', housr_url: '', makemytrip_url: 'https://www.makemytrip.com/hotels/vizag', goibibo_url: '' },
    { property_id: 'P5', property_name: 'Housr Gachibowli', city: 'Hyderabad', is_active: false, housr_url: '', makemytrip_url: '', goibibo_url: '' }
  ];
}

export const XSS = '<img src=x onerror="window.__xss=1">';

export function reviewSnapshots(today) {
  return [
    {
      property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 4.2, scale: 5, label: 'Very Good', ratings_count: 765, reviews_count: null,
      updated_at: `${today}T07:40:00.000Z`, reviews: [{ rating: 5, title: 'Great', text: 'Lovely stay', author: 'Asha', traveller: 'Couple', when: '26 Nov 2026' }]
    },
    {
      property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.1, scale: 5, label: '', ratings_count: 401, reviews_count: 127,
      updated_at: `${today}T07:40:00.000Z`, reviews: [{ rating: 1, title: '<b>bad</b>', text: XSS, author: 'Ravi', traveller: 'Solo', when: 'Dec 2026' }]
    }
  ];
}

export function reviewLog(today) {
  const seen = `${today}T07:40:00.000Z`;
  return [
    { review_id: 'go-1', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 4, title: 'Nice', text: 'Clean rooms', author: 'Meera', traveller: 'Couple', stay_label: '', stay_date: addDays(today, -12), stay_precision: 'day', first_seen: seen, last_seen: seen },
    { review_id: 'go-2', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 1, title: 'Noisy', text: XSS, author: 'Ravi', traveller: 'Solo', stay_label: '', stay_date: addDays(today, -6), stay_precision: 'day', first_seen: seen, last_seen: seen },
    { review_id: 'ma-3', property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 5, title: 'Superb', text: 'Loved it', author: 'Asha', traveller: 'Family', stay_label: '', stay_date: addDays(today, -3), stay_precision: 'day', first_seen: seen, last_seen: seen },
    { review_id: 'go-4', property: 'Housr Vizag', city: 'Vizag', site: 'goibibo', rating: 2, title: '', text: 'Average', author: 'Kiran', traveller: '', stay_label: '', stay_date: '', first_seen: `${addDays(today, -3)}T07:40:00.000Z`, last_seen: seen },
    { review_id: 'ma-5', property: 'Housr Banjara', city: 'Hyderabad', site: 'makemytrip', rating: 4, title: 'Good', text: 'Friendly staff', author: 'Sana', traveller: 'Business', stay_label: '', stay_date: addDays(today, -2), stay_precision: 'day', first_seen: seen, last_seen: seen }
  ];
}

export function ratingHistory(today) {
  const at = day => `${day}T04:40:00.000Z`;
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
