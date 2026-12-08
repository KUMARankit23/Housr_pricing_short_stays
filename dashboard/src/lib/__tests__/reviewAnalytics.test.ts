import { describe, expect, it } from 'vitest';
import {
  currentRatings, entityRows, filterReviews, latestAsOf, newRatings, normalizeHistory, normalizeLog, ratingTrend,
  reviewDay, starStats, summarizeByPeriod, travellerMix, SITE_LABEL, bucketStart, type ReviewFilters
} from '../reviewAnalytics';
import { ratingHistory, reviewLog, TODAY } from '../../test/fixtures';
import { addDays } from '../stayDate';

const history = normalizeHistory(ratingHistory());
const log = normalizeLog(reviewLog());
const f: ReviewFilters = { from: addDays(TODAY, -29), to: TODAY, site: 'all', city: 'all', property: 'all', basis: 'stay' };
const catalog = [
  { property: 'Housr Wakad', city: 'Pune' },
  { property: 'Housr Vizag', city: 'Vizag' },
  { property: 'Housr Banjara', city: 'Hyderabad' }
];

describe('normalisation', () => {
  it('coerces numbers, drops unknown sites, keeps only YYYY-MM-DD stay dates', () => {
    const rows = normalizeLog([
      { review_id: 1, property: 'A', site: 'goibibo', rating: '4', stay_date: '2026-12-01', stay_precision: 'day' },
      { property: 'A', site: 'goibibo', rating: 'x', stay_date: '1 Dec 2026', stay_precision: 'week' },
      { property: 'A', site: 'booking', rating: 5 },
      { site: 'goibibo', rating: 5 },
      null
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ id: '1', rating: 4, stayDate: '2026-12-01', stayPrecision: 'day', city: '' });
    expect(rows[1]).toMatchObject({ id: '', rating: 0, stayDate: '', stayPrecision: '' });
  });

  it('sorts history oldest first and drops undated points', () => {
    const h = normalizeHistory([
      { captured_at: '2026-12-08T04:40:00.000Z', property: 'A', site: 'makemytrip', rating: '4.5', ratings_count: '' },
      { captured_at: '2026-12-01T04:40:00.000Z', property: 'A', site: 'makemytrip', rating: 4 },
      { captured_at: '', property: 'A', site: 'makemytrip' },
      { captured_at: '2026-12-01T04:40:00.000Z', property: 'A', site: 'agoda' }
    ]);
    expect(h.map(p => p.day)).toEqual(['2026-12-01', '2026-12-08']);
    expect(h[1]).toMatchObject({ rating: 4.5, ratingsCount: null, reviewsCount: null });
    expect(SITE_LABEL).toEqual({ makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' });
    expect(bucketStart('2026-12-08', 'week')).toBe('2026-12-07');
  });
});

describe('filters and stats', () => {
  it('filters by stay date (falling back to first seen) and scope, case-insensitively', () => {
    expect(filterReviews(log, f).map(r => r.id)).toEqual(['go-1', 'go-2', 'ma-3', 'go-4', 'ma-5']);
    expect(filterReviews(log, { ...f, from: addDays(TODAY, -7) }).map(r => r.id)).toEqual(['go-2', 'ma-3', 'go-4', 'ma-5']);
    expect(filterReviews(log, { ...f, city: 'pune', site: 'goibibo' }).map(r => r.id)).toEqual(['go-1', 'go-2']);
    expect(filterReviews(log, { ...f, property: ' HOUSR VIZAG ' }).map(r => r.id)).toEqual(['go-4']);
    expect(reviewDay(log[3], 'stay')).toBe(addDays(TODAY, -3));
    expect(reviewDay(log[0], 'seen')).toBe(TODAY);
  });

  it('clamps stars into 1..5 buckets', () => {
    const s = starStats(normalizeLog([
      { property: 'A', site: 'goibibo', rating: 0.2 }, { property: 'A', site: 'goibibo', rating: 4.6 }, { property: 'A', site: 'goibibo', rating: 7 }
    ]));
    expect(s.byStar).toEqual({ 1: 1, 2: 0, 3: 0, 4: 0, 5: 2 });
    expect(s.positive).toBeCloseTo(2 / 3);
    expect(starStats([])).toEqual({ count: 0, avg: null, positive: 0, negative: 0, byStar: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
  });

  it('counts travellers, most common first', () => {
    expect(travellerMix(log)).toEqual([
      { traveller: 'Couple', count: 1 }, { traveller: 'Solo', count: 1 }, { traveller: 'Family', count: 1 },
      { traveller: 'Not stated', count: 1 }, { traveller: 'Business', count: 1 }
    ]);
  });
});

describe('ratings over time', () => {
  it('takes the latest point per property+site at or before a day', () => {
    const latest = latestAsOf(history, addDays(TODAY, -1), { site: 'all', city: 'all', property: 'all' });
    expect(latest.get('housr wakad|goibibo')?.ratingsCount).toBe(390);
    expect(latest.has('housr vizag|goibibo')).toBe(false);
  });

  it('computes new ratings from the counter with a pre-period baseline', () => {
    const scope = { site: 'all' as const, city: 'all', property: 'all' };
    // Wakad GI 380 -> 401 (=21, baseline from day -40), MMT first seen in period 750 -> 765 (=15),
    // Vizag first seen today (=0), Banjara 200 -> 210 (=10)
    expect(newRatings(history, f.from, f.to, scope)).toBe(46);
    expect(newRatings(history, addDays(TODAY, -7), TODAY, { ...scope, site: 'goibibo' })).toBe(11);
  });

  it('ignores counter resets', () => {
    const h = normalizeHistory([
      { captured_at: '2026-12-01T04:40:00.000Z', property: 'A', site: 'goibibo', ratings_count: 100 },
      { captured_at: '2026-12-05T04:40:00.000Z', property: 'A', site: 'goibibo', ratings_count: 10 }
    ]);
    expect(newRatings(h, '2026-12-02', '2026-12-08', { site: 'all', city: 'all', property: 'all' })).toBe(0);
  });

  it('averages current ratings per site', () => {
    const c = currentRatings(history, TODAY, { site: 'all', city: 'all', property: 'all' });
    expect(c.find(x => x.site === 'goibibo')).toEqual({ site: 'goibibo', avgRating: 3.75, totalRatings: 483, properties: 2 });
    expect(c.find(x => x.site === 'makemytrip')?.avgRating).toBeCloseTo(4.15);
    expect(currentRatings(history, TODAY, { site: 'makemytrip', city: 'all', property: 'all' })).toHaveLength(1);
    expect(currentRatings([], TODAY, { site: 'all', city: 'all', property: 'all' })[0].avgRating).toBeNull();
  });

  it('builds a trend per bucket', () => {
    const trend = ratingTrend(history, { ...f, from: addDays(TODAY, -8), to: TODAY }, 'week');
    expect(trend[trend.length - 1]).toMatchObject({ goibibo: 3.75, makemytrip: 4.15 });
    expect(trend[0].period).toBe(bucketStart(addDays(TODAY, -8), 'week'));
  });

  it('summarises each period with clipped first/last buckets', () => {
    const weeks = summarizeByPeriod(history, log, f, 'week', 'All properties');
    expect(weeks[0].periodStart <= f.from).toBe(true);
    expect(weeks.reduce((n, w) => n + w.newReviews, 0)).toBe(5);
    expect(weeks.reduce((n, w) => n + w.newRatings, 0)).toBe(46);
    const last = weeks[weeks.length - 1];
    expect(last).toMatchObject({ scope: 'All properties', site: 'all', totalRatings: 483 + 765 + 210 });
  });

  it('builds property and city comparison rows with change vs the previous period', () => {
    const props = entityRows('property', history, log, f, catalog);
    const wakad = props.find(p => p.name === 'Housr Wakad')!;
    expect(wakad.mmt).toEqual({ rating: 4.2, label: '', ratings: 765 });
    expect(wakad.goibibo).toEqual({ rating: 3.8, ratings: 401, reviews: 127 });
    expect(wakad.avgRating).toBeCloseTo(4.0);
    expect(wakad.ratingChange).toBeNull(); // 30-day window: nothing captured by the start of the previous period (day -59)
    const week = entityRows('property', history, log, { ...f, from: addDays(TODAY, -6) }, catalog).find(p => p.name === 'Housr Wakad')!;
    expect(week.ratingChange).toBeCloseTo(4.0 - 3.6); // compared with the start of the previous period (day -13): goibibo 3.6 only
    expect(wakad.newReviews).toBe(3);
    expect(wakad.negativePct).toBeCloseTo(1 / 3);
    const vizag = props.find(p => p.name === 'Housr Vizag')!;
    expect(vizag.mmt).toBeNull();
    expect(vizag.ratingChange).toBeNull();
    const cities = entityRows('city', history, log, f, catalog);
    expect(cities.map(c => c.name)).toEqual(['Pune', 'Vizag', 'Hyderabad']);
    expect(cities.find(c => c.name === 'Hyderabad')?.mmt?.ratings).toBe(210);
  });
});
