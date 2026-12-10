import { describe, expect, it } from 'vitest';
import {
  captureMs, compAlerts, compSnapshot, compTrend, findListingUrl, median, missingLinks, nightsBetween,
  noIndexReason, normalizeCompPrices, normalizeCompSets, otaLinkProblem, priceMoves, priceOn, rankShare, suggestAction, type CompPrice
} from '../compAnalytics';
import type { PricingRecord } from '../../types/pricing';
import type { ReviewSnapshot } from '../../types/review';

const NIGHT = '2026-12-10';
const sets = normalizeCompSets({
  competitors: [
    { comp_id: 'GGN-5-a', comp_set_id: 'ggn-5', competitor: 'A', role: 'Core', makemytrip_url: 'https://www.makemytrip.com/a', is_active: 'TRUE', baseline_rating: 4.3, baseline_reviews: 188 },
    { comp_id: 'GGN-5-b', comp_set_id: 'GGN-5', competitor: 'B', makemytrip_url: 'https://www.makemytrip.com/b', is_active: true, baseline_rating: 4.7 },
    { comp_id: 'GGN-5-c', comp_set_id: 'GGN-5', competitor: 'C', makemytrip_url: 'https://www.makemytrip.com/c', is_active: true },
    { comp_id: 'GGN-5-d', comp_set_id: 'GGN-5', competitor: 'D', is_active: true },
    { comp_id: 'GGN-5-e', comp_set_id: 'GGN-5', competitor: 'E (off)', makemytrip_url: 'https://www.makemytrip.com/e', is_active: false },
    { comp_id: 'X-1', comp_set_id: 'GGN-6', competitor: 'Other set', makemytrip_url: 'https://www.makemytrip.com/x' },
    { competitor: 'no id' }
  ],
  rules: [
    { comp_set_id: 'GGN-5', housr_property: 'Housr 38 Medanta', floor: 1200, ceiling: 2400, target_index: 0.85, max_change_slot: 0.1 },
    { housr_property: 'no set' }
  ]
});
const rule = sets.rules[0];
const cp = (o: Partial<Record<string, unknown>>) => ({ captured_at: '2026-12-10 10:20:00', run_id: 'r1', checkin: NIGHT, comp_set_id: 'GGN-5', site: 'makemytrip', sold_out: 'NO', ...o });
const prices: CompPrice[] = normalizeCompPrices([
  cp({ comp_id: 'GGN-5-a', competitor: 'A', after_discount: 2000, taxes: 240, final: 2240, captured_at: '2026-12-10 10:05:00' }),
  cp({ comp_id: 'GGN-5-a', competitor: 'A', after_discount: 1500, taxes: 180, final: 1680, rating: 4.2, ratings_count: 200 }),   // latest wins, -25%
  cp({ comp_id: 'GGN-5-b', competitor: 'B', final: 2016, taxes: 216 }),   // pre-tax = final - taxes = 1800
  cp({ comp_id: 'GGN-5-c', competitor: 'C', sold_out: 'YES' }),
  cp({ comp_id: 'GGN-5-a', competitor: 'A', site: 'goibibo', after_discount: 999 }),
  cp({ comp_id: 'GGN-5-a', competitor: 'A', checkin: '2026-12-11', after_discount: 2500 }),
  { site: 'booking', comp_id: 'z', checkin: NIGHT },
  { site: 'goibibo', comp_id: 'z', checkin: 'today' }
]);
const housr = (o: Partial<PricingRecord>): PricingRecord => ({ capturedAt: '2026-12-10 10:00:00', checkin: NIGHT, checkout: '2026-12-11', property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', soldOut: 'NO', ...o });
const housrRecords = [
  housr({ afterDiscount: 1700, taxes: 204, final: 1904, capturedAt: '2026-12-10 09:00:00' }),
  housr({ afterDiscount: 1600, taxes: 192, final: 1792 }),
  housr({ site: 'goibibo', afterDiscount: 1500 }),
  housr({ checkin: '2026-12-11', afterDiscount: 2600 })
];
const ratings: ReviewSnapshot[] = [{ property: 'housr 38 medanta', city: 'Gurugram', site: 'makemytrip', rating: 4.0, scale: 5, label: '', ratings_count: 120, reviews_count: null, reviews: [], updated_at: '' }];
const base = { rule, competitors: sets.competitors, compPrices: prices, housrRecords, housrRatings: ratings, site: 'makemytrip' as const, basis: 'pretax' as const };

describe('normalisation', () => {
  it('keeps valid rows, upper-cases set ids, reads booleans and numbers', () => {
    expect(sets.competitors).toHaveLength(6);
    expect(sets.competitors[0]).toMatchObject({ compSetId: 'GGN-5', isActive: true, baselineRating: 4.3 });
    expect(sets.competitors[4].isActive).toBe(false);
    expect(sets.rules).toHaveLength(1);
    expect(rule).toMatchObject({ floor: 1200, targetIndex: 0.85 });
    expect(prices).toHaveLength(6);
    expect(prices.find(p => p.compId === 'GGN-5-c')?.soldOut).toBe(true);
  });
});

describe('basics', () => {
  it('median handles odd, even and empty', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it('price basis: pre-tax prefers after-discount, else final − taxes', () => {
    expect(priceOn({ afterDiscount: 100, taxes: 12, final: 112 }, 'pretax')).toBe(100);
    expect(priceOn({ taxes: 12, final: 112 }, 'pretax')).toBe(100);
    expect(priceOn({ final: 112 }, 'pretax')).toBeNull();
    expect(priceOn({ afterDiscount: 100, final: 112 }, 'final')).toBe(112);
  });
  it('capture times are read as India time regardless of the browser zone', () => {
    expect(captureMs('2026-12-10 10:00:00')).toBe(Date.parse('2026-12-10T04:30:00Z'));
    expect(captureMs('2026-12-10T04:30:00.000Z')).toBe(Date.parse('2026-12-10T04:30:00Z'));
    expect(captureMs('')).toBeNull();
  });
  it('nightsBetween is inclusive and safe', () => {
    expect(nightsBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(nightsBetween('2026-12-05', '2026-12-01')).toEqual([]);
  });
});

describe('snapshot for one property, night and OTA', () => {
  const s = compSnapshot({ ...base, night: NIGHT });
  it('uses the latest Housr and competitor capture of that night and OTA only', () => {
    expect(s.housr).toMatchObject({ status: 'available', price: 1600, final: 1792, rating: 4.0 });
    const a = s.entries.find(e => e.compId === 'GGN-5-a')!;
    expect(a).toMatchObject({ status: 'available', price: 1500, gap: 100, minutesFromHousr: 20, rating: 4.2, ratingSource: 'live' });
    expect(a.gapPct).toBeCloseTo(100 / 1500);
  });
  it('sold-out, no-data and no-link competitors are separated; inactive and other sets left out', () => {
    expect(s.entries.map(e => [e.compId, e.status])).toEqual([
      ['GGN-5-a', 'available'], ['GGN-5-b', 'available'], ['GGN-5-c', 'sold_out'], ['GGN-5-d', 'no_link']
    ]);
    expect([s.available, s.soldOut, s.missing]).toEqual([2, 1, 1]);
  });
  it('median, index, rank and gap use available competitors only', () => {
    expect(s.median).toBe(1650);
    expect(s.min).toBe(1500); expect(s.max).toBe(1800);
    expect(s.index).toBeCloseTo(1600 / 1650);
    expect(s.gapToMedian).toBe(-50);
    expect([s.rank, s.rankOf]).toEqual([2, 3]);
    expect(s.soldOutShare).toBeCloseTo(1 / 3);
  });
  it('ratings: live first, tracker baseline as fallback, compared with Housr', () => {
    const b = s.entries.find(e => e.compId === 'GGN-5-b')!;
    expect(b).toMatchObject({ rating: 4.7, ratingSource: 'tracker' });
    expect(s.medianRating).toBe(4.45);
    expect(s.ratingGap).toBeCloseTo(-0.45);
    expect(s.higherRated).toBe(2);
  });
  it('final-price basis compares prices including tax; floor, ceiling and suggestion stay before tax', () => {
    const f = compSnapshot({ ...base, night: NIGHT, basis: 'final' });
    expect(f.housr.price).toBe(1792);
    expect(f.housr.pretax).toBe(1600);
    expect(f.median).toBe((1680 + 2016) / 2);
    expect(f.entries.find(e => e.compId === 'GGN-5-a')).toMatchObject({ price: 1680, pretax: 1500, final: 1680 });
    const pre = compSnapshot({ ...base, night: NIGHT, basis: 'pretax' });
    const floored = (s: typeof f) => suggestAction({ index: s.index, target: s.rule.targetIndex, soldOut: s.soldOut, price: s.housr.pretax, floor: 1700, ceiling: null, maxChange: null });
    expect(floored(f)).toMatchObject({ code: 'below_floor', suggestedPrice: 1700 });
    expect(floored(pre)).toMatchObject({ code: 'below_floor', suggestedPrice: 1700 });
    const highFloor = compSnapshot({ ...base, night: NIGHT, basis: 'final', rule: { ...base.rule, floor: 1700 } });
    expect(highFloor.action.code).toBe('below_floor');
    expect(highFloor.action.detail).toContain('₹1600');
  });
  it('Housr sold out or missing → no index and a clear action', () => {
    const sold = compSnapshot({ ...base, night: NIGHT, housrRecords: [housr({ soldOut: 'YES' })] });
    expect(sold.housr.status).toBe('sold_out'); expect(sold.index).toBeNull(); expect(sold.rank).toBeNull();
    const none = compSnapshot({ ...base, night: NIGHT, housrRecords: [] });
    expect(none.housr.status).toBe('no_data'); expect(none.action.code).toBe('no_data');
    expect(sold.action.label).toBe('Nothing to price: sold out');
    expect(none.action.label).toBe('No Housr price');
  });
});

describe('why a card has no index', () => {
  const MASTER = ['Housr 38 Medanta', 'Housr Wakad'];
  const allCompsSold = normalizeCompPrices(['GGN-5-a', 'GGN-5-b', 'GGN-5-c', 'GGN-5-d'].map(id => cp({ comp_id: id, sold_out: 'YES' })));
  const snap = (o: Partial<Parameters<typeof compSnapshot>[0]>) => compSnapshot({ ...base, night: NIGHT, ...o });

  it('an indexed card has no reason', () => {
    expect(noIndexReason(snap({}), MASTER)).toBeNull();
  });
  it('Housr sold out; everyone sold out', () => {
    const housrSold = [housr({ soldOut: 'YES' })];
    expect(noIndexReason(snap({ housrRecords: housrSold }), MASTER)).toBe('housr_sold_out');
    expect(noIndexReason(snap({ housrRecords: housrSold, compPrices: allCompsSold }), MASTER)).toBe('all_sold_out');
  });
  it('Housr priced but every competitor sold out, or no competitor price yet', () => {
    expect(noIndexReason(snap({ compPrices: allCompsSold }), MASTER)).toBe('comps_sold_out');
    expect(noIndexReason(snap({ compPrices: [] }), MASTER)).toBe('no_comp_prices');
  });
  it('Housr not read yet vs property not in Property_Master', () => {
    expect(noIndexReason(snap({ housrRecords: [] }), MASTER)).toBe('housr_not_read');
    expect(noIndexReason(snap({ housrRecords: [] }), ['Housr Wakad'])).toBe('not_in_master');
    expect(noIndexReason(snap({ housrRecords: [] }), ['  housr 38 MEDANTA '])).toBe('housr_not_read');   // names match like everywhere else
  });
  it('never claims "not in property list" before the list has loaded', () => {
    expect(noIndexReason(snap({ housrRecords: [] }), null)).toBe('housr_not_read');
  });
});

describe('suggested action (tracker rules)', () => {
  const at = (o: Partial<Parameters<typeof suggestAction>[0]>) => suggestAction({ index: 0.85, target: 0.85, soldOut: 0, price: 1500, floor: 1200, ceiling: 2400, maxChange: 0.1, ...o });
  it('floor and ceiling come first', () => {
    expect(at({ price: 1100 })).toMatchObject({ code: 'below_floor', suggestedPrice: 1200 });
    expect(at({ price: 2500 })).toMatchObject({ code: 'above_ceiling', suggestedPrice: 2400 });
  });
  it('2+ competitors sold out → raise 10% (capped by step limit and ceiling)', () => {
    expect(at({ soldOut: 2 })).toMatchObject({ code: 'raise_10', suggestedPrice: 1650 });
    expect(at({ soldOut: 3, price: 2300 }).suggestedPrice).toBe(2400);
    expect(at({ soldOut: 2, maxChange: 0.05 }).suggestedPrice).toBe(1580);
  });
  it('below target → raise 5%; above → cut 5% (never under floor); within ±0.10 → hold', () => {
    expect(at({ index: 0.7 })).toMatchObject({ code: 'raise_5', suggestedPrice: 1580 });
    expect(at({ index: 1.1 })).toMatchObject({ code: 'cut_5', suggestedPrice: 1430 });
    expect(at({ index: 1.1, price: 1250 }).suggestedPrice).toBe(1200);
    expect(at({ index: 0.9 })).toMatchObject({ code: 'hold', suggestedPrice: 1500 });
    expect(at({ index: null })).toMatchObject({ code: 'no_data' });
    expect(at({ target: null, index: 0.85 }).code).toBe('hold');
  });
});

describe('over time and alerts', () => {
  it('trend has one point per night; rank share counts compared nights', () => {
    const t = compTrend(base, ['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(t.map(p => [p.night, p.housr, p.median])).toEqual([['2026-12-10', 1600, 1650], ['2026-12-11', 2600, 2500], ['2026-12-12', null, null]]);
    expect(rankShare(t)).toEqual({ nights: 2, cheapest: 0, middle: 1, dearest: 1 });
  });
  it('price moves of 20%+ between the two latest captures are found', () => {
    const moves = priceMoves(prices, NIGHT, 'makemytrip', 'pretax');
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ compId: 'GGN-5-a', from: 2000, to: 1500 });
    expect(moves[0].change).toBeCloseTo(-0.25);
  });
  it('alerts: compression, most expensive, rating gap, price moves; high first', () => {
    const p2 = normalizeCompPrices([
      cp({ comp_id: 'GGN-5-a', sold_out: 'YES' }), cp({ comp_id: 'GGN-5-b', sold_out: 'YES' }), cp({ comp_id: 'GGN-5-c', after_discount: 1000 })
    ]);
    const s = compSnapshot({ ...base, compPrices: p2, night: NIGHT });
    const alerts = compAlerts([s], p2, 'pretax');
    expect(alerts[0].level).toBe('high');
    expect(alerts.map(a => a.message).join(' | ')).toMatch(/2 of 4 competitors sold out/);
    const s2 = compSnapshot({ ...base, night: NIGHT });
    const a2 = compAlerts([s2], prices, 'pretax').map(a => a.message).join(' | ');
    expect(a2).toMatch(/rated 0\.5★ below/);
    expect(a2).toMatch(/A dropped its price 25%/);
  });
  it('missing links and search links', () => {
    expect(missingLinks(sets.competitors).map(c => c.compId)).toEqual(['GGN-5-d']);
    const url = new URL(findListingUrl({ competitor: 'Windchime 853', city: 'Gurugram' }, 'goibibo'));
    expect(url.hostname).toBe('www.google.com');
    expect(url.searchParams.get('q')).toBe('Windchime 853 Gurugram site:goibibo.com');
  });
});

describe('link checks', () => {
  it('accepts only https MakeMyTrip / Goibibo hotel pages', () => {
    expect(otaLinkProblem('', 'makemytrip')).toBeNull();
    expect(otaLinkProblem('https://www.makemytrip.com/hotels/hotel-details/?hotelId=1', 'makemytrip')).toBeNull();
    expect(otaLinkProblem('https://www.goibibo.com/hotels/x/', 'goibibo')).toBeNull();
    expect(otaLinkProblem('http://www.makemytrip.com/x', 'makemytrip')).toMatch(/https/);
    expect(otaLinkProblem('https://www.makemytrip.global/x', 'makemytrip')).toMatch(/makemytrip\.com/);
    expect(otaLinkProblem('https://goibibo.com.evil.io/x', 'goibibo')).toMatch(/goibibo\.com/);
    expect(otaLinkProblem('not a link', 'goibibo')).toMatch(/valid/);
  });
});
