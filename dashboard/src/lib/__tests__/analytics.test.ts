// Run with `npm test` (Vite compiles this file, Node's built-in runner executes it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketStart, bucketsBetween, bucketLabel, istDay, previousPeriod } from '../periods';
import { csvCell, toCsv, csvFileName, istDateTime } from '../csv';
import {
  normalizeHistory, normalizeLog, filterReviews, starStats, newRatings, currentRatings,
  summarizeByPeriod, entityRows, reviewDay, type ReviewFilters
} from '../reviewAnalytics';

test('periods: weeks start Monday, months/years, labels, ranges', () => {
  assert.equal(bucketStart('2026-12-08', 'week'), '2026-12-07');   // Tue -> Mon
  assert.equal(bucketStart('2026-12-13', 'week'), '2026-12-07');   // Sun -> same week
  assert.equal(bucketStart('2026-12-14', 'week'), '2026-12-14');
  assert.equal(bucketStart('2027-01-01', 'week'), '2026-12-28');   // crosses the year
  assert.equal(bucketStart('2026-12-08', 'month'), '2026-12-01');
  assert.equal(bucketStart('2026-12-08', 'year'), '2026-01-01');
  assert.deepEqual(bucketsBetween('2026-11-15', '2027-01-10', 'month'), ['2026-11-01', '2026-12-01', '2027-01-01']);
  assert.equal(bucketsBetween('2026-12-01', '2026-12-31', 'day').length, 31);
  assert.equal(bucketLabel('2026-12-07', 'week'), 'Week of 7 Dec 2026');
  assert.deepEqual(previousPeriod('2026-12-01', '2026-12-31'), { from: '2026-10-31', to: '2026-11-30' });
  assert.equal(istDay('2026-12-07T19:00:00.000Z'), '2026-12-08', 'UTC evening is next day in India');
  assert.equal(istDay('2026-12-08 13:56:44'), '2026-12-08', 'sheet timestamps are already India time');
});

test('csv: escaping, formula-injection guard, numbers, IST times, file names', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+91 98765'), "'+91 98765");
  assert.equal(csvCell(1155.004), '1155');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell('₹1,155'), '"₹1,155"');
  assert.equal(istDateTime('2026-12-08T08:26:00.000Z'), '2026-12-08 13:56');
  assert.equal(toCsv([{ header: 'A', value: (r: { a: number }) => r.a }], [{ a: 1 }, { a: 2 }]), 'A\r\n1\r\n2');
  assert.equal(csvFileName('Reviews', 'Hyderabad', 'monthly', '2026-01-01_to_2026-12-31'), 'housr-reviews_hyderabad_monthly_2026-01-01-to-2026-12-31.csv');
});

const history = normalizeHistory([
  { captured_at: '2026-11-30T04:40:00.000Z', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.7, ratings_count: 390, reviews_count: 120 },
  { captured_at: '2026-12-01T04:40:00.000Z', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.8, ratings_count: 395, reviews_count: 124 },
  { captured_at: '2026-12-08T07:40:00.000Z', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.8, ratings_count: 401, reviews_count: 127 },
  { captured_at: '2026-12-08T07:40:00.000Z', property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 3.5, ratings_count: 765, reviews_count: null },
  { captured_at: '2026-12-08T07:40:00.000Z', property: 'Vizag', city: 'Vizag', site: 'goibibo', rating: 3.7, ratings_count: 82, reviews_count: 22 },
  { captured_at: 'not a date', property: 'Bad', city: 'X', site: 'goibibo' },
  { captured_at: '2026-12-08T07:40:00.000Z', property: 'Bad', city: 'X', site: 'amazon' }
]);
const log = normalizeLog([
  { review_id: 'go-1', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 4, stay_date: '2026-11-26', stay_precision: 'day', first_seen: '2026-12-08T07:40:00.000Z', traveller: 'Couple' },
  { review_id: 'go-2', property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 1, stay_date: '2026-12-02', stay_precision: 'day', first_seen: '2026-12-08T07:40:00.000Z' },
  { review_id: 'ma-3', property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', rating: 5, stay_date: '2026-12-01', stay_precision: 'month', first_seen: '2026-12-08T07:40:00.000Z' },
  { review_id: 'go-4', property: 'Vizag', city: 'Vizag', site: 'goibibo', rating: 2, stay_date: '', first_seen: '2026-12-05T07:40:00.000Z' }
]);
const all: ReviewFilters = { from: '2026-12-01', to: '2026-12-31', site: 'all', city: 'all', property: 'all', basis: 'stay' };

test('normalization drops bad rows; history sorted', () => {
  assert.equal(history.length, 5);
  assert.equal(log.length, 4);
  assert.equal(history[0].day, '2026-11-30');
});

test('review day follows the basis switch (stay date, falling back to first seen)', () => {
  assert.equal(reviewDay(log[0], 'stay'), '2026-11-26');
  assert.equal(reviewDay(log[0], 'seen'), '2026-12-08');
  assert.equal(reviewDay(log[3], 'stay'), '2026-12-05', 'no stay date -> first seen');
});

test('filters: period, site, city, property', () => {
  assert.deepEqual(filterReviews(log, all).map(r => r.id), ['go-2', 'ma-3', 'go-4'], 'go-1 stayed in Nov');
  assert.deepEqual(filterReviews(log, { ...all, basis: 'seen' }).map(r => r.id), ['go-1', 'go-2', 'ma-3', 'go-4']);
  assert.deepEqual(filterReviews(log, { ...all, site: 'goibibo', city: 'Pune' }).map(r => r.id), ['go-2']);
  assert.deepEqual(filterReviews(log, { ...all, property: 'vizag' }).map(r => r.id), ['go-4']);
});

test('star stats: average, positive/negative shares, distribution', () => {
  const s = starStats(filterReviews(log, all));
  assert.equal(s.count, 3);
  assert.ok(Math.abs((s.avg ?? 0) - 8 / 3) < 1e-9);
  assert.ok(Math.abs(s.negative - 2 / 3) < 1e-9);
  assert.ok(Math.abs(s.positive - 1 / 3) < 1e-9);
  assert.deepEqual(s.byStar, { 1: 1, 2: 1, 3: 0, 4: 0, 5: 1 });
  assert.equal(starStats([]).avg, null);
});

test('new ratings = counter difference, with a baseline before the period', () => {
  // Wakad Goibibo: last before Dec 1 is 390 (Nov 30), last in Dec is 401 => 11
  assert.equal(newRatings(history, '2026-12-01', '2026-12-31', { site: 'goibibo', city: 'all', property: 'Housr Wakad' }), 11);
  // Dec 2..8: baseline 395 (Dec 1) -> 401 = 6
  assert.equal(newRatings(history, '2026-12-02', '2026-12-08', { site: 'goibibo', city: 'all', property: 'Housr Wakad' }), 6);
  // Tracking started inside the period (MMT, Vizag): first count is the baseline => 0, never the full total
  assert.equal(newRatings(history, '2026-12-01', '2026-12-31', { site: 'makemytrip', city: 'all', property: 'all' }), 0);
});

test('current ratings: average of latest per property, totals summed', () => {
  const c = currentRatings(history, '2026-12-31', { site: 'all', city: 'all', property: 'all' });
  const gi = c.find(x => x.site === 'goibibo')!;
  assert.equal(gi.properties, 2);
  assert.ok(Math.abs((gi.avgRating ?? 0) - 3.75) < 1e-9);
  assert.equal(gi.totalRatings, 483);
  assert.equal(c.find(x => x.site === 'makemytrip')!.totalRatings, 765);
});

test('period summary rows per week and city roll-up', () => {
  const weeks = summarizeByPeriod(history, log, all, 'week', 'All properties');
  assert.equal(weeks[0].periodStart, '2026-11-30');
  assert.equal(weeks.reduce((a, w) => a + w.newReviews, 0), 3, 'each review counted once across buckets');
  const cities = entityRows('city', history, log, all, [{ property: 'Housr Wakad', city: 'Pune' }, { property: 'Vizag', city: 'Vizag' }]);
  const pune = cities.find(c => c.name === 'Pune')!;
  assert.equal(pune.newReviews, 2);
  assert.equal(pune.goibibo?.ratings, 401);
  assert.equal(pune.mmt?.ratings, 765);
  const props = entityRows('property', history, log, { ...all, city: 'Vizag' }, [{ property: 'Housr Wakad', city: 'Pune' }, { property: 'Vizag', city: 'Vizag' }]);
  assert.deepEqual(props.map(p => p.name), ['Vizag'], 'city filter limits the property table');
});
