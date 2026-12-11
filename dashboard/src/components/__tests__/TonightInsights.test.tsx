import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { TonightInsights } from '../analytics/TonightInsights';
import { freezeDate, pricingRecords, reviewSnapshots, TODAY } from '../../test/fixtures';
import { mockApi } from '../../test/api';
import { propertyViews, renderWithStay } from '../../test/render';
import { captureDownloads, readCsv } from '../../test/downloads';

const all = pricingRecords();
const tonight = all.filter(r => r.checkin === TODAY);

function setup() {
  freezeDate();
  mockApi({ 'GET /api/reviews': reviewSnapshots() });
  return renderWithStay(<TonightInsights records={tonight} allRecords={all} properties={propertyViews()} />);
}

const board = () => screen.getByRole('region', { name: 'All properties' });
const boardNames = () => within(board()).queryAllByRole('heading', { level: 4 }).map(h => h.textContent);
const stat = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;

describe('TonightInsights KPIs', () => {
  it('headline counts comparable properties only', () => {
    setup();
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Housr is the cheapest place to book for 1 of 3 properties');
    expect(screen.getByText(/Tonight ·/)).toBeInTheDocument();
  });

  it('averages Housr and lowest-OTA prices over comparable properties only', () => {
    setup();
    // Gachibowli (₹9,000) has no competitor price, so it must not inflate the average.
    expect(stat('Our average price')).toBe('₹3,050');
    expect(stat('Cheapest other site (avg)')).toBe('₹2,700');
    const gap = ((2000 - 2100) / 2100 + 150 / 3000 + 1000 / 3000) / 3 * 100;
    expect(stat('We cost more by')).toBe(`+${gap.toFixed(1)}%`);
  });

  it('counts sold-out listings over the latest capture per property and site', () => {
    setup();
    expect(stat('Sold out')).toBe('2 / 12');
    const tiles = screen.getByRole('region', { name: 'Price position summary' });
    const sold = within(tiles).getByRole('button', { name: /Sold out/ });
    expect(sold).toBeDisabled();
    expect(sold).toHaveTextContent('out of 12 prices checked');
    expect(within(tiles).getByRole('button', { name: /We are cheapest/ })).toHaveTextContent('1');
    expect(within(tiles).getByRole('button', { name: /About the same/ })).toHaveTextContent('1');
    expect(within(tiles).getByRole('button', { name: /We cost more/ })).toHaveTextContent('1');
  });

  it('shows an empty headline when nothing is comparable', () => {
    freezeDate();
    mockApi({ 'GET /api/reviews': [] });
    renderWithStay(<TonightInsights records={tonight.filter(r => r.property === 'Housr Gachibowli')} allRecords={[]} properties={[]} />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Watching 1 property. Waiting for prices from other sites to compare.');
    expect(stat('Our average price')).toBe('—');
    expect(screen.getByText('Not enough history yet. The trend fills in as nightly prices are collected.')).toBeInTheDocument();
  });
});

describe('TonightInsights property board', () => {
  it('lists every property, biggest Housr premium first', () => {
    setup();
    expect(within(board()).getByText(/5 of 5 properties/)).toBeInTheDocument();
    expect(boardNames().slice(0, 3)).toEqual(['Housr Koramangala', 'Housr Banjara', 'Housr Wakad']);
    expect(boardNames().slice(3).sort()).toEqual(['Housr Gachibowli', 'Housr Vizag']);
    const kor = within(board()).getByRole('heading', { name: 'Housr Koramangala' }).closest('article')!;
    expect(kor).toHaveTextContent('₹1,000 more (33%)');
    const wakad = within(board()).getByRole('heading', { name: 'Housr Wakad' }).closest('article')!;
    expect(wakad).toHaveTextContent('₹100 cheaper');
    const banjara = within(board()).getByRole('heading', { name: 'Housr Banjara' }).closest('article')!;
    expect(banjara).toHaveTextContent('Sold out');
    const gachi = within(board()).getByRole('heading', { name: 'Housr Gachibowli' }).closest('article')!;
    expect(gachi).toHaveTextContent('Can’t compare');
    expect(gachi).toHaveTextContent('Not checked');
  });

  it('filters by KPI tile (toggle), chip and search', async () => {
    const { user } = setup();
    const tiles = screen.getByRole('region', { name: 'Price position summary' });
    const above = within(tiles).getByRole('button', { name: /We cost more/ });
    await user.click(above);
    expect(above).toHaveAttribute('aria-pressed', 'true');
    expect(boardNames()).toEqual(['Housr Koramangala']);
    expect(within(board()).getByText(/1 of 5 properties/)).toBeInTheDocument();
    await user.click(above);
    expect(boardNames()).toHaveLength(5);

    await user.click(within(board()).getByRole('button', { name: 'Can’t compare yet' }));
    expect(boardNames().sort()).toEqual(['Housr Gachibowli', 'Housr Vizag']);
    await user.click(within(board()).getByRole('button', { name: 'All' }));
    await user.type(within(board()).getByRole('textbox', { name: 'Search properties' }), 'PUNE');
    expect(boardNames()).toEqual(['Housr Wakad']);
  });

  it('opens listing links in a new tab with rel=noopener', () => {
    setup();
    const wakad = within(board()).getByRole('heading', { name: 'Housr Wakad' }).closest('article')!;
    const links = within(wakad).getAllByRole('link');
    expect(links.map(a => a.getAttribute('aria-label'))).toEqual([
      'Open Housr Wakad on Housr', 'Open Housr Wakad on MakeMyTrip', 'Open Housr Wakad on Goibibo'
    ]);
    for (const a of links) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a.getAttribute('rel')).toMatch(/\bnoopener\b/);
      expect(a.getAttribute('rel')).toMatch(/\bnoreferrer\b/);
    }
    expect(links[1]).toHaveAttribute('href', 'https://www.makemytrip.com/hotels/wakad');
    const banjara = within(board()).getByRole('heading', { name: 'Housr Banjara' }).closest('article')!;
    expect(within(banjara).getAllByRole('link')).toHaveLength(1);
  });

  it('shows guest ratings on the board cards', async () => {
    setup();
    const wakad = within(board()).getByRole('heading', { name: 'Housr Wakad' }).closest('article')!;
    expect(await within(wakad).findByText(/4.2\/5/)).toBeInTheDocument();
  });
});

describe('TonightInsights CSV exports', () => {
  it('offers four exports and writes the KPI summary', async () => {
    const downloads = captureDownloads();
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    const menu = screen.getByRole('menu', { name: 'Download CSV' });
    expect(within(menu).getAllByRole('menuitem').map(i => i.querySelector('span')?.textContent)).toEqual([
      'KPI summary', 'Property board', 'Final price by property', 'Average price by stay night'
    ]);
    await user.click(within(menu).getByRole('menuitem', { name: /KPI summary/ }));
    expect(downloads[0].fileName).toBe(`housr-overview-kpis_${TODAY}.csv`);
    const csv = await readCsv(downloads[0].blob);
    expect(csv.bom).toBe(true);
    expect(csv.header).toEqual(['Metric', 'Value', 'Formula', 'Properties included']);
    expect(csv.rows.map(r => r[0])).toEqual([
      'Our average price', 'Cheapest other site (avg)', 'We cost more by (%)', 'Sold out', 'Prices checked',
      'We are cheapest', 'About the same (within 5%)', 'We cost more (over 5%)', 'Can’t compare yet'
    ]);
    expect(csv.rows[0][1]).toBe('3050');
    expect(csv.rows[3][1]).toBe('2');
    expect(csv.rows[4][1]).toBe('12');
    expect(await screen.findByRole('status')).toHaveTextContent('Downloaded 9 rows');
  });

  it('exports the filtered board with its columns and a descriptive name', async () => {
    const downloads = captureDownloads();
    const { user } = setup();
    await user.click(within(screen.getByRole('region', { name: 'Price position summary' })).getByRole('button', { name: /We cost more/ }));
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await user.click(screen.getByRole('menuitem', { name: /Property board/ }));
    expect(downloads[0].fileName).toBe(`housr-overview-property-board_${TODAY}_above-market.csv`);
    const csv = await readCsv(downloads[0].blob);
    expect(csv.header).toEqual([
      'Property', 'City', 'Check-in', 'Housr final', 'MakeMyTrip final', 'Goibibo final', 'Lowest OTA site', 'Lowest OTA final',
      'Gap (INR)', 'Gap %', 'Position', 'Housr availability', 'MakeMyTrip availability', 'Goibibo availability'
    ]);
    expect(csv.rows).toEqual([[
      'Housr Koramangala', 'Bengaluru', TODAY, '4000', '3000', '3200', 'MakeMyTrip', '3000', '1000', '33.33', 'above market', 'Available', 'Available', 'Available'
    ]]);
  });

  it('exports the price chart data and the 14-night trend', async () => {
    const downloads = captureDownloads();
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await user.click(screen.getByRole('menuitem', { name: /Final price by property/ }));
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await user.click(screen.getByRole('menuitem', { name: /Average price by stay night/ }));
    expect(downloads.map(d => d.fileName)).toEqual([
      `housr-overview-price-by-property_${TODAY}.csv`,
      'housr-overview-stay-night-trend_2026-11-25-to-2026-12-08.csv'
    ]);
    const bars = await readCsv(downloads[0].blob);
    expect(bars.header).toEqual(['Property', 'City', 'Housr final', 'MakeMyTrip final', 'Goibibo final']);
    expect(bars.rows).toHaveLength(5);
    expect(bars.rows[0]).toEqual(['Housr Gachibowli', 'Hyderabad', '9000', '', '']);
    const trend = await readCsv(downloads[1].blob);
    expect(trend.header).toEqual(['Night', 'Avg Housr final', 'Avg MakeMyTrip final', 'Avg Goibibo final']);
    expect(trend.rows).toHaveLength(14);
    expect(trend.rows[12]).toEqual(['2026-12-07', '1900', '2000', '']);
    expect(trend.rows[13][0]).toBe(TODAY);
  });

  it('supports keyboard navigation in the menu', async () => {
    captureDownloads();
    const { user } = setup();
    const trigger = screen.getByRole('button', { name: /Download CSV/ });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(items[3]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(items[3]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(items[0]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
