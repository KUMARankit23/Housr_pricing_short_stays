// Property Pricing, Pricing Intelligence, Historical Analytics, Collection Logs, Settings.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PropertyPricing } from '../PropertyPricing';
import { PricingIntelligence } from '../PricingIntelligence';
import { HistoricalAnalytics } from '../HistoricalAnalytics';
import { CollectionLogs } from '../CollectionLogs';
import { Settings } from '../Settings';
import { freezeDate, pricingRows, standardApi, TODAY } from '../../test/fixtures';
import { mockApi } from '../../test/api';
import { renderWithStay } from '../../test/render';
import { captureDownloads, readCsv } from '../../test/downloads';
import { RAW_RECORD_COLUMNS } from '../../lib/pricingExport';
import { clearSharedGets } from '../../services/api';

const RAW_HEADERS = RAW_RECORD_COLUMNS.map(c => c.header);

function prepare(api: Record<string, unknown> = {}, at?: Date) {
  freezeDate(at);
  mockApi({ ...standardApi(), ...api });
}

const tableRows = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row').slice(1);

describe('Property Pricing', () => {
  async function setup(hash = 'pricing') {
    window.location.hash = hash;
    prepare();
    const utils = renderWithStay(<PropertyPricing />);
    await screen.findByText(/Page 1 of 1/);
    return utils;
  }

  it('shows tonight’s comparisons and filters them', async () => {
    const { user } = await setup();
    expect(screen.getByText('Page 1 of 1 · 5 matching rows')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by OTA'), 'makemytrip');
    expect(screen.getByText(/· 4 matching rows/)).toBeInTheDocument();
    expect(window.location.hash).toBe('#pricing?ota=makemytrip&pageSize=25');
    await user.selectOptions(screen.getByLabelText('Filter by availability'), 'sold_out');
    expect(screen.getByText(/· 1 matching rows/)).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Housr Vizag' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by availability'), 'all');
    await user.selectOptions(screen.getByLabelText('Filter by OTA'), 'all');
    await user.type(screen.getByLabelText('Search properties'), 'hyder');
    expect(screen.getAllByRole('rowheader').map(r => r.textContent).sort()).toEqual(['Housr Banjara', 'Housr Gachibowli']);
    await user.type(screen.getByLabelText('Search properties'), 'zzz');
    expect(screen.getByText('No observations match these filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
  });

  it('reads filters from the URL hash and sorts the table', async () => {
    const { user } = await setup('pricing?search=housr&availability=available&pageSize=50');
    expect(screen.getByLabelText('Search properties')).toHaveValue('housr');
    expect(screen.getByLabelText('Rows per page')).toHaveValue('50');
    expect(screen.getByText(/· 4 matching rows/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sort by Housr final' }));
    expect(screen.getAllByRole('rowheader').map(r => r.textContent)).toEqual(['Housr Wakad', 'Housr Banjara', 'Housr Koramangala', 'Housr Gachibowli']);
    await user.click(screen.getByRole('button', { name: 'Sort by Housr final' }));
    expect(screen.getAllByRole('rowheader')[0]).toHaveTextContent('Housr Gachibowli');
    await user.click(screen.getByRole('button', { name: 'Sort by Lowest OTA' }));
    await user.click(screen.getByRole('button', { name: 'Sort by City' }));
    await user.click(screen.getByRole('button', { name: 'Sort by Check-in' }));
    await user.click(screen.getByRole('button', { name: 'Sort by Captured' }));
    expect(screen.getAllByRole('rowheader')).toHaveLength(4);
  });

  it('exports every matching row with all columns', async () => {
    const downloads = captureDownloads();
    const { user } = await setup();
    await user.selectOptions(screen.getByLabelText('Filter by OTA'), 'goibibo');
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(downloads[0].fileName).toBe(`housr-property-pricing_${TODAY}_goibibo.csv`);
    const csv = await readCsv(downloads[0].blob);
    const perSite = (site: string) => ['after discount', 'coupon name', 'coupon amount', 'taxes', 'sold out', 'captured at (IST)'].map(c => `${site} ${c}`);
    expect(csv.header).toEqual([
      'Property', 'City', 'Check-in', 'Housr final', 'MakeMyTrip final', 'Goibibo final', 'Lowest OTA', 'Lowest OTA final',
      'Housr availability', 'Captured at (IST)', ...perSite('Housr'), ...perSite('MakeMyTrip'), ...perSite('Goibibo')
    ]);
    expect(csv.rows).toHaveLength(3);
    const banjara = csv.rows.find(r => r[0] === 'Housr Banjara')!;
    expect(banjara.slice(0, 10)).toEqual(['Housr Banjara', 'Hyderabad', TODAY, '3150', '3000', '2500', 'MakeMyTrip', '3000', 'Available', `${TODAY} 13:00`]);
    expect(banjara[26]).toBe('YES');
  });

  it('shows a retryable error', async () => {
    window.location.hash = 'pricing';
    prepare({ 'GET /api/pricing': { status: 502, body: { error: 'down' } } }, new Date('2026-12-08T10:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { user } = renderWithStay(<PropertyPricing />);
    expect(await screen.findByText('Pricing observations could not be loaded.')).toBeInTheDocument();
    mockApi({ 'GET /api/pricing': pricingRows() });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/· 5 matching rows/)).toBeInTheDocument();
  });
});

describe('Pricing Intelligence', () => {
  it('applies the 10% rule and exports the full comparison', async () => {
    const downloads = captureDownloads();
    prepare({}, new Date('2026-12-08T10:01:00Z'));
    const { user } = renderWithStay(<PricingIntelligence />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2 + 5);
    const wakad = within(table).getByText('Housr Wakad').closest('tr')!;
    expect(wakad).toHaveTextContent('Website too high');
    expect(wakad).toHaveTextContent('4.8%'); // cheaper than OTA by 4.76%, not 476%
    expect(wakad).toHaveTextContent('Goibibo coupon GOSTAY (₹150)');
    const banjara = within(table).getByText('Housr Banjara').closest('tr')!;
    expect(banjara).toHaveTextContent('Goibibo: sold out; listed ₹2,800');
    expect(banjara).toHaveTextContent('-5%');
    expect(within(table).getByText('Housr Gachibowli').closest('tr')).toHaveTextContent('No competitor rate');
    expect(within(table).getByText('Housr Vizag').closest('tr')).toHaveTextContent('Housr website: sold out; listed ₹1,800');

    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(downloads[0].fileName).toBe(`housr-pricing-intelligence_${TODAY}.csv`);
    const csv = await readCsv(downloads[0].blob);
    expect(csv.header).toEqual([
      'Captured at (IST)', 'Property', 'City', 'Check-in',
      'Housr website listed', 'Housr website after discount', 'Housr website taxes', 'Housr website final', 'Housr website availability',
      'MakeMyTrip listed', 'MakeMyTrip after discount', 'MakeMyTrip extra coupon', 'MakeMyTrip taxes and fees', 'MakeMyTrip final', 'MakeMyTrip availability',
      'Goibibo listed', 'Goibibo after discount', 'Goibibo extra coupon', 'Goibibo taxes and fees', 'Goibibo final', 'Goibibo availability',
      'Lowest OTA final', 'Lowest OTA site', 'Website target', 'Price cut needed', 'Website cheaper than OTA by %', 'Status', 'Remarks'
    ]);
    expect(csv.rows).toHaveLength(5);
    const b = csv.rows.find(r => r[1] === 'Housr Banjara')!;
    expect(b[19]).toBe(''); // sold-out Goibibo final is blank
    expect(b[20]).toBe('Sold out');
    expect(b.slice(21, 27)).toEqual(['3000', 'MakeMyTrip', '2700', '450', '-5', 'Website too high']);
    const v = csv.rows.find(r => r[1] === 'Housr Vizag')!;
    expect(v[20]).toBe('Not captured');
    expect(v[26]).toBe('No website rate');

    await user.click(screen.getByRole('button', { name: 'Scroll table right' }));
    await user.click(screen.getByRole('button', { name: 'Scroll table left' }));
  });
});

describe('Historical Analytics', () => {
  it('exports the price trend, observations and period analytics for the range', async () => {
    const downloads = captureDownloads();
    prepare({}, new Date('2026-12-08T10:02:00Z'));
    const { user } = renderWithStay(<HistoricalAnalytics />);
    const select = await screen.findByRole('combobox', { name: 'Select property for historical analytics' });
    await waitFor(() => expect(select).toHaveDisplayValue('Housr Wakad · Pune'));
    expect(within(screen.getByRole('region', { name: 'Stay date' })).getByText('25 Nov – 8 Dec')).toBeInTheDocument();
    const availability = screen.getByRole('region', { name: 'Latest availability observations' });
    expect(within(availability).getAllByRole('listitem')).toHaveLength(6);

    await user.click(screen.getByRole('button', { name: /^Download CSV$/ }));
    await user.click(screen.getByRole('menuitem', { name: /Price trend/ }));
    await user.click(screen.getByRole('button', { name: /^Download CSV$/ }));
    await user.click(screen.getByRole('menuitem', { name: /Observations \(6\)/ }));
    await user.click(screen.getByRole('button', { name: /Download CSV \(2 rows\)/ }));
    const range = '2026-11-25-to-2026-12-08';
    expect(downloads.map(d => d.fileName)).toEqual([
      `housr-price-trend_housr-wakad_pune_${range}.csv`,
      `housr-observations_housr-wakad_pune_${range}.csv`,
      `housr-pricing-analytics_weekly_all-cities_${range}.csv`
    ]);
    const [trend, obs, periods] = await Promise.all(downloads.map(d => readCsv(d.blob)));
    expect(trend.header).toEqual(['Check-in', 'Housr final', 'MakeMyTrip final', 'Goibibo final']);
    expect(trend.rows).toEqual([['2026-12-07', '1900', '2000', ''], [TODAY, '2000', '2200', '2100']]);
    expect(obs.header).toEqual([...RAW_HEADERS, 'Availability']);
    expect(obs.rows).toHaveLength(6);
    expect(periods.header[0]).toBe('Period start');
    expect(periods.rows.map(r => r[0])).toEqual(['2026-11-30', '2026-12-07']);
    expect(periods.rows[1][8]).toBe('4'); // comparable property-nights in range (future stay excluded)

    await user.selectOptions(screen.getByRole('combobox', { name: 'City' }), 'each');
    expect(screen.getByRole('button', { name: /Download CSV \(5 rows\)/ })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'month');
    await user.selectOptions(screen.getByRole('combobox', { name: 'City' }), 'Pune');
    await user.click(screen.getByRole('button', { name: /Download CSV \(1 row\)/ }));
    expect(downloads[3].fileName).toBe(`housr-pricing-analytics_monthly_pune_${range}.csv`);
    await user.selectOptions(select, select.querySelectorAll('option')[1].value);
    expect(select).not.toHaveDisplayValue('Housr Wakad · Pune');
  });
});

describe('Collection Logs', () => {
  it('filters by IST capture day inclusive of the "to" day and exports', async () => {
    const downloads = captureDownloads();
    prepare({}, new Date('2026-12-08T10:03:00Z'));
    const user = userEvent.setup();
    render(<CollectionLogs />);
    await screen.findByRole('table');
    expect(screen.getByText('20 returned observations.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter from date'), { target: { value: TODAY } });
    fireEvent.change(screen.getByLabelText('Filter to date'), { target: { value: TODAY } });
    expect(tableRows('Pricing records returned by the collection endpoint')).toHaveLength(15);
    fireEvent.change(screen.getByLabelText('Filter to date'), { target: { value: '2026-12-07' } });
    expect(screen.getByText('No records match these filters.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter from date'), { target: { value: '2026-12-07' } });
    expect(tableRows('Pricing records returned by the collection endpoint')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Filter from date'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Filter to date'), { target: { value: '' } });
    await user.selectOptions(screen.getByLabelText('Filter by record status'), 'warning');
    expect(tableRows('Pricing records returned by the collection endpoint').length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByLabelText('Filter by record status'), 'valid');
    await user.selectOptions(screen.getByLabelText('Filter by OTA channel'), 'goibibo');
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(downloads[0].fileName).toBe('housr-collection-logs_goibibo_valid.csv');
    const csv = await readCsv(downloads[0].blob);
    expect(csv.header).toEqual([...RAW_HEADERS, 'Availability', 'Data checks']);
    expect(csv.rows.every(r => r[5] === 'Goibibo' && r[19] === 'No warnings')).toBe(true);
  });

  it('treats ISO capture times as India-time days', async () => {
    prepare({ 'GET /api/pricing': [{ ...pricingRows()[1], captured_at: '2026-12-07T19:00:00.000Z' }] }, new Date('2026-12-08T10:04:00Z'));
    render(<CollectionLogs />);
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Filter from date'), { target: { value: TODAY } });
    fireEvent.change(screen.getByLabelText('Filter to date'), { target: { value: TODAY } });
    expect(tableRows('Pricing records returned by the collection endpoint')).toHaveLength(1); // 00:30 IST on the 8th
  });

  it('shows a retryable error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    prepare({ 'GET /api/pricing': { status: 500, body: {} } }, new Date('2026-12-08T10:05:00Z'));
    render(<CollectionLogs />);
    expect(await screen.findByText('Collection records could not be loaded.')).toBeInTheDocument();
  });
});

describe('Settings', () => {
  it('shows the property count and handles errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi(standardApi());
    const { unmount } = render(<Settings />);
    expect(await screen.findByText('5')).toBeInTheDocument();
    expect(screen.getByText(/returned Property_Master rows/)).toBeInTheDocument();
    unmount();
    clearSharedGets(); // more than 15 s later: the shared answer has expired
    mockApi({ 'GET /api/properties': { status: 500, body: {} } });
    const user = userEvent.setup();
    render(<Settings />);
    expect(await screen.findByText('Property configuration could not be loaded.')).toBeInTheDocument();
    mockApi({ 'GET /api/properties': [] });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Unavailable from the current response.')).toBeInTheDocument();
  });
});
