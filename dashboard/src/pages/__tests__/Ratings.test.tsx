import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Ratings } from '../Ratings';
import { freezeDate, propertyRows, ratingHistory, reviewLog, reviewSnapshots, TODAY, XSS } from '../../test/fixtures';
import { mockApi } from '../../test/api';
import { captureDownloads, readCsv } from '../../test/downloads';

const RANGE = '2026-11-09-to-2026-12-08';

async function setup(api: Record<string, unknown> = {}) {
  freezeDate();
  mockApi({
    'GET /api/reviews/log': reviewLog(),
    'GET /api/ratings/history': ratingHistory(),
    'GET /api/reviews': reviewSnapshots(),
    'GET /api/properties': propertyRows(),
    ...api
  });
  const user = userEvent.setup();
  render(<Ratings />);
  await screen.findByRole('button', { name: /Pune/ });
  return user;
}

const tile = (label: string) => screen.getByText(label, { selector: 'p' }).closest('div.lift') as HTMLElement;
const tileValue = (label: string) => tile(label).querySelector('.text-kpi')?.textContent;
const propertyTable = () => screen.getByRole('table');
const tableNames = () => within(propertyTable()).getAllByRole('row').slice(1).map(r => r.querySelector('td')?.textContent);

describe('Ratings: all properties', () => {
  it('shows the rating summary for the last 30 days', async () => {
    await setup();
    expect(tileValue('MakeMyTrip rating')).toBe('4.15');
    expect(tileValue('Goibibo rating')).toBe('3.75');
    expect(tileValue('Total ratings')).toBe('1,458');
    expect(tileValue('New ratings')).toBe('46');
    expect(tileValue('New written reviews')).toBe('5');
    expect(tileValue('Positive / negative')).toBe('60% / 40%');
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Weekly' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('lists cities and properties that have rating data', async () => {
    await setup();
    const cities = screen.getByRole('region', { name: 'Cities' });
    expect(within(cities).getAllByRole('button').map(b => b.querySelector('p')?.textContent)).toEqual(['Pune', 'Hyderabad', 'Vizag']);
    expect(tableNames()).toEqual(['Housr Banjara', 'Housr Wakad', 'Housr Vizag']); // by avg rating, desc (4.1, 4.0, 3.7)
    expect(within(cities).getByRole('button', { name: /Pune/ })).toHaveTextContent('1,166 ratings · 3 new reviews');
  });

  it('sorts the property table by a column, toggling direction', async () => {
    const user = await setup();
    const header = within(propertyTable()).getByRole('columnheader', { name: 'New reviews' });
    await user.click(header);
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(tableNames()[0]).toBe('Housr Wakad');
    await user.click(header);
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(tableNames()[2]).toBe('Housr Wakad');
  });

  it('renders review text safely (no HTML injection)', async () => {
    await setup();
    const feed = screen.getByRole('region', { name: 'Reviews' });
    expect(within(feed).getByText(XSS)).toBeInTheDocument();
    expect(feed.querySelector('img')).toBeNull();
    expect(within(feed).getByText('5 reviews · All properties · newest first')).toBeInTheDocument();
  });

  it('filters the feed by stars and search text', async () => {
    const user = await setup();
    const feed = screen.getByRole('region', { name: 'Reviews' });
    await user.click(within(feed).getByRole('button', { name: '4★' }));
    expect(within(feed).getAllByRole('listitem')).toHaveLength(2);
    await user.type(within(feed).getByRole('textbox', { name: 'Search reviews' }), 'friendly');
    expect(within(feed).getAllByRole('listitem')).toHaveLength(1);
    expect(within(feed).getByText('Friendly staff')).toBeInTheDocument();
    await user.type(within(feed).getByRole('textbox', { name: 'Search reviews' }), 'zzz');
    expect(within(feed).getByText('No reviews match.')).toBeInTheDocument();
  });

  it('applies site, period, granularity and date-basis filters', async () => {
    const user = await setup();
    await user.click(screen.getByRole('button', { name: 'Goibibo' }));
    expect(screen.queryByText('MakeMyTrip rating')).not.toBeInTheDocument();
    expect(tileValue('New written reviews')).toBe('3');
    await user.click(screen.getByRole('button', { name: '7 days' }));
    expect(tileValue('New written reviews')).toBe('2'); // go-2 (stay -6), go-4 (first seen -3)
    await user.selectOptions(screen.getByRole('combobox', { name: /Review date/ }), 'seen');
    expect(tileValue('New written reviews')).toBe('3'); // all goibibo reviews were first seen this week
    await user.click(screen.getByRole('button', { name: 'Monthly' }));
    expect(screen.getByText(/Monthly · average rating at the end of each period/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Custom' }));
    const from = screen.getByLabelText('From');
    expect(from).toHaveValue('2026-12-02');
  });

  it('falls back to the latest snapshot when history is empty', async () => {
    freezeDate();
    mockApi({
      'GET /api/reviews/log': [],
      'GET /api/ratings/history': [],
      'GET /api/reviews': reviewSnapshots(),
      'GET /api/properties': propertyRows()
    });
    render(<Ratings />);
    expect(await screen.findByText(/Showing the latest snapshot only/)).toBeInTheDocument();
    await waitFor(() => expect(tileValue('MakeMyTrip rating')).toBe('4.2'));
    // snapshot reviews with "26 Nov 2026" / "Dec 2026" stay dates are parsed into the feed
    expect(within(screen.getByRole('region', { name: 'Reviews' })).getByText('Lovely stay')).toBeInTheDocument();
  });

  it('shows an API error when history fails but snapshots work', async () => {
    freezeDate();
    mockApi({
      'GET /api/reviews/log': { status: 502, body: { error: 'down' } },
      'GET /api/ratings/history': { status: 502, body: { error: 'down' } },
      'GET /api/reviews': [],
      'GET /api/properties': []
    });
    render(<Ratings />);
    expect(await screen.findByText(/Showing the latest snapshot only/)).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('No rating data yet for this selection.')).toBeInTheDocument();
  });
});

describe('Ratings: drill-down all → city → property', () => {
  it('focuses a city, then a property, then goes back', async () => {
    const user = await setup();
    await user.click(within(screen.getByRole('region', { name: 'Cities' })).getByRole('button', { name: /Pune/ }));
    const scope = screen.getByRole('navigation', { name: 'Ratings scope' });
    expect(within(scope).getByRole('button', { name: /Pune/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('region', { name: 'Cities' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Properties in Pune' })).toBeInTheDocument();
    expect(tableNames()).toEqual(['Housr Wakad']);
    expect(screen.getByRole('combobox', { name: /City/ })).toHaveValue('Pune');

    await user.click(within(propertyTable()).getByText('Housr Wakad'));
    const hero = screen.getByRole('region', { name: 'Housr Wakad' });
    expect(within(hero).getByText('Pune')).toBeInTheDocument();
    expect(hero).toHaveTextContent('MakeMyTrip4.2/5');
    expect(hero).toHaveTextContent('Very Good · 765 ratings');
    expect(hero).toHaveTextContent('Goibibo3.1/5');
    expect(hero).toHaveTextContent('401 ratings · 127 reviews');
    expect(screen.getByRole('region', { name: 'Who is reviewing' })).toHaveTextContent('Couple · 1');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(within(scope).getByText('Housr Wakad')).toBeInTheDocument();
    expect(tileValue('New written reviews')).toBe('3');

    await user.click(within(hero).getByRole('button', { name: /Back to Pune/ }));
    expect(screen.getByRole('heading', { name: 'Properties in Pune' })).toBeInTheDocument();
    await user.click(within(scope).getByRole('button', { name: /All properties/ }));
    expect(screen.getByRole('region', { name: 'Cities' })).toBeInTheDocument();
  });

  it('scrolls the <main> scroll container back to the top when opening a property', async () => {
    freezeDate();
    mockApi({
      'GET /api/reviews/log': reviewLog(),
      'GET /api/ratings/history': ratingHistory(),
      'GET /api/reviews': reviewSnapshots(),
      'GET /api/properties': propertyRows()
    });
    const user = userEvent.setup();
    render(<main><Ratings /></main>);
    const main = document.querySelector('main')!;
    const scrollTo = vi.fn();
    main.scrollTo = scrollTo as unknown as typeof main.scrollTo;
    await user.click(await within(await screen.findByRole('table')).findByText('Housr Wakad'));
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
  });

  it('keeps the filter card (and its Download CSV menu) above the property hero', async () => {
    await setup();
    expect(screen.getByRole('region', { name: 'Ratings filters' })).toHaveClass('relative', 'z-20');
  });

  it('opens a property from the property dropdown and with the keyboard', async () => {
    const user = await setup();
    await user.selectOptions(screen.getByRole('combobox', { name: /Property/ }), 'Housr Vizag');
    expect(screen.getByRole('region', { name: 'Housr Vizag' })).toHaveTextContent('Not listed');
    await user.click(within(screen.getByRole('navigation', { name: 'Ratings scope' })).getByRole('button', { name: /All properties/ }));
    const row = within(propertyTable()).getByText('Housr Banjara').closest('tr')!;
    row.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'Housr Banjara' })).toBeInTheDocument();
  });
});

describe('Ratings: CSV menu', () => {
  it('downloads every export type with the right file names and columns', async () => {
    const downloads = captureDownloads();
    const user = await setup();
    const labels: string[] = [];
    for (let i = 0; i < 7; i++) {
      await user.click(screen.getByRole('button', { name: 'Download CSV' }));
      const items = within(screen.getByRole('menu')).getAllByRole('menuitem');
      expect(items).toHaveLength(7);
      labels.push((items[i].textContent ?? '').trim());
      await user.click(items[i]);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    }
    expect(labels).toEqual([
      'Weekly summary · All properties', 'Weekly summary · each property', 'Weekly summary · each city',
      'All reviews in view (5)', 'Rating history (every run)', 'Property comparison table', 'City comparison table'
    ]);
    expect(downloads.map(d => d.fileName)).toEqual([
      `housr-ratings-summary-by-period_all-properties_weekly_${RANGE}.csv`,
      `housr-ratings-summary-by-property_all-properties_weekly_${RANGE}.csv`,
      `housr-ratings-summary-by-city_all-properties_weekly_${RANGE}.csv`,
      `housr-reviews_all-properties_${RANGE}.csv`,
      `housr-rating-history_all-properties_${RANGE}.csv`,
      `housr-ratings-property-comparison_all-properties_${RANGE}.csv`,
      `housr-ratings-city-comparison_all-properties_${RANGE}.csv`
    ]);
    const csvs = await Promise.all(downloads.map(d => readCsv(d.blob)));
    const summaryHeader = [
      'Period start', 'Period', 'Scope', 'City', 'Site', 'Average rating (end of period)', 'Total ratings (end of period)',
      'New ratings', 'New written reviews', 'Average stars of new reviews', 'Positive % (4-5 stars)', 'Negative % (1-2 stars)'
    ];
    expect(csvs[0].header).toEqual(summaryHeader);
    expect(csvs[0].rows.map(r => r[0])).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']);
    expect(csvs[0].rows.reduce((n, r) => n + Number(r[8]), 0)).toBe(5);
    expect(csvs[0].rows.reduce((n, r) => n + Number(r[7]), 0)).toBe(46);
    expect(csvs[0].rows[4][4]).toBe('MakeMyTrip + Goibibo');
    expect(csvs[1].rows).toHaveLength(15);
    expect(new Set(csvs[1].rows.map(r => r[2]))).toEqual(new Set(['Housr Wakad', 'Housr Banjara', 'Housr Vizag']));
    expect(csvs[2].rows).toHaveLength(15);
    expect(csvs[3].header).toEqual([
      'Review day (stay date)', 'Property', 'City', 'Site', 'Stars', 'Title', 'Review', 'Guest', 'Traveller',
      'Stay (as shown)', 'Stay date', 'Stay date precision', 'First seen (IST)', 'Last seen (IST)', 'Review id'
    ]);
    expect(csvs[3].rows).toHaveLength(5);
    expect(csvs[3].rows.find(r => r[14] === 'go-2')?.[6]).toBe(XSS);
    expect(csvs[3].rows[0][12]).toBe(`${TODAY} 13:10`);
    expect(csvs[4].header).toEqual(['Captured (IST)', 'Day', 'Property', 'City', 'Site', 'Rating', 'Total ratings', 'Total reviews']);
    expect(csvs[4].rows).toHaveLength(7);
    expect(csvs[5].header).toEqual([
      'Property', 'City', 'MakeMyTrip rating', 'MakeMyTrip total ratings', 'Goibibo rating', 'Goibibo total ratings',
      'Goibibo total reviews', 'Average rating', 'Rating change vs previous period', 'New ratings', 'New written reviews',
      'Average stars of new reviews', 'Negative % (1-2 stars)'
    ]);
    expect(csvs[5].rows.map(r => r[0])).toEqual(['Housr Banjara', 'Housr Wakad', 'Housr Vizag']);
    expect(csvs[5].rows[1].slice(1, 8)).toEqual(['Pune', '4.2', '765', '3.8', '401', '127', '4']);
    expect(csvs[6].header[0]).toBe('City');
    expect(csvs[6].header).toHaveLength(12);
    expect(csvs[6].rows.map(r => r[0])).toEqual(['Pune', 'Hyderabad', 'Vizag']);
    expect(await screen.findByText('Downloaded 3 rows', { selector: 'p' })).toBeInTheDocument();
  });

  it('names exports after the drilled-down scope and site', async () => {
    const downloads = captureDownloads();
    const user = await setup();
    await user.click(within(screen.getByRole('region', { name: 'Cities' })).getByRole('button', { name: /Pune/ }));
    await user.click(within(propertyTable()).getByText('Housr Wakad'));
    await user.click(screen.getByRole('button', { name: 'Goibibo' }));
    await user.click(screen.getByRole('button', { name: 'Daily' }));
    await user.click(screen.getByRole('button', { name: 'Download CSV' }));
    await user.click(screen.getByRole('menuitem', { name: /Daily summary · Housr Wakad/ }));
    await user.click(screen.getByRole('button', { name: 'Download CSV' }));
    await user.click(screen.getByRole('menuitem', { name: /All reviews in view/ }));
    expect(downloads.map(d => d.fileName)).toEqual([
      `housr-ratings-summary-by-period_housr-wakad_goibibo_daily_${RANGE}.csv`,
      `housr-reviews_housr-wakad_goibibo_${RANGE}.csv`
    ]);
    const summary = await readCsv(downloads[0].blob);
    expect(summary.rows).toHaveLength(30);
    expect(summary.rows[0].slice(2, 5)).toEqual(['Housr Wakad', 'Pune', 'Goibibo']);
    const reviews = await readCsv(downloads[1].blob);
    expect(reviews.rows.map(r => r[14]).sort()).toEqual(['go-1', 'go-2']);
  });
});
