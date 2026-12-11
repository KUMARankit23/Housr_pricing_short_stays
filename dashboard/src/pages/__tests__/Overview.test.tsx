import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { Overview } from '../Overview';
import { freezeDate, standardApi, TODAY } from '../../test/fixtures';
import { mockApi } from '../../test/api';
import { renderWithStay } from '../../test/render';
import { captureDownloads, readCsv } from '../../test/downloads';

async function setup(api: Record<string, unknown> = {}, props: Parameters<typeof Overview>[0] = {}) {
  freezeDate();
  mockApi({ ...standardApi(), ...api });
  const utils = renderWithStay(<Overview {...props} />);
  await screen.findByRole('region', { name: 'Overview metrics' });
  return utils;
}

const summary = () => screen.getByRole('region', { name: 'Executive overview' });

describe('Overview', () => {
  it('shows tonight’s insights and the executive summary', async () => {
    await setup();
    expect(screen.getByRole('heading', { name: /Housr is the cheapest place to book for 1 of 3 properties/ })).toBeInTheDocument();
    expect(within(summary()).getByText('Housr is priced above the lowest OTA on 2 of 3 comparable properties.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Total properties: 5. Open details' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Total observations: 13. Open details' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sold-out OTA pairs: 2. Open details' })).toBeInTheDocument();
    const leaderboard = screen.getByRole('region', { name: 'Price-gap leaderboard' });
    expect(within(leaderboard).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '1. Housr Koramangala₹1,000MakeMyTrip · 33.3%',
      '2. Housr Banjara₹150MakeMyTrip · 5%'
    ]);
  });

  it('opens a KPI detail dialog with a table and closes it with Escape, returning focus', async () => {
    const { user } = await setup();
    const card = screen.getByRole('button', { name: 'Sold-out OTA pairs: 2. Open details' });
    await user.click(card);
    const dialog = screen.getByRole('dialog', { name: 'Sold-out OTA pairs' });
    const rows = within(dialog).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Housr BanjaraHyderabadP2GoibiboSold out');
    expect(within(dialog).getByRole('button', { name: 'Close overview data details' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card).toHaveFocus();
  });

  it('opens every KPI detail without crashing', async () => {
    const { user } = await setup();
    const cards = within(screen.getByRole('region', { name: 'Overview metrics' })).getAllByRole('button');
    expect(cards).toHaveLength(10);
    for (const card of cards) {
      await user.click(card);
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('heading', { level: 2 })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: /Close/ }));
    }
    await user.click(screen.getByRole('button', { name: 'View activity data' }));
    expect(within(screen.getByRole('dialog')).getAllByRole('row')).toHaveLength(11);
    await user.click(screen.getByRole('button', { name: 'Close overview data details' }));
    await user.click(within(summary()).getByRole('button', { name: 'View comparisons' }));
    expect(screen.getByRole('dialog', { name: 'Price-gap comparisons' })).toBeInTheDocument();
  });

  it('traps focus inside the detail dialog', async () => {
    const { user } = await setup();
    await user.click(screen.getByRole('button', { name: 'Total properties: 5. Open details' }));
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: /Close/ });
    const table = within(dialog).getByRole('region');
    expect(close).toHaveFocus();
    await user.tab();
    expect(table).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(table).toHaveFocus();
  });

  it('opens the property drawer from the leaderboard', async () => {
    const onOpenProperty = vi.fn();
    const onCloseProperty = vi.fn();
    const { user } = await setup({}, { onOpenProperty, onCloseProperty });
    await user.click(within(screen.getByRole('region', { name: 'Price-gap leaderboard' })).getByRole('button', { name: /Housr Koramangala/ }));
    expect(onOpenProperty).toHaveBeenCalledWith(expect.objectContaining({ property: 'Housr Koramangala', gap: 1000 }));
    const drawer = screen.getByRole('dialog', { name: 'Housr Koramangala' });
    expect(drawer).toHaveTextContent('Price gap ₹1,000 (33.3%) versus MakeMyTrip.');
    expect(drawer).toHaveTextContent('Insufficient historical data for a price trend.');
    await user.click(within(drawer).getByRole('button', { name: 'Close property details' }));
    expect(onCloseProperty).toHaveBeenCalled();
  });

  it('opens the property drawer from the URL hash', async () => {
    window.location.hash = `overview?property=Housr+Banjara&city=Hyderabad&checkin=${TODAY}`;
    await setup();
    expect(await screen.findByRole('dialog', { name: 'Housr Banjara' })).toHaveTextContent('Lowest observed price');
  });

  it('exports overview metrics and price gaps', async () => {
    const downloads = captureDownloads();
    const { user } = await setup();
    const menuButton = within(summary()).getByRole('button', { name: /Download CSV/ });
    await user.click(menuButton);
    await user.click(screen.getByRole('menuitem', { name: /Overview metrics/ }));
    await user.click(menuButton);
    await user.click(screen.getByRole('menuitem', { name: /Price-gap comparisons/ }));
    expect(downloads.map(d => d.fileName)).toEqual([`housr-overview-metrics_${TODAY}.csv`, `housr-overview-price-gaps_${TODAY}.csv`]);
    const metrics = await readCsv(downloads[0].blob);
    expect(metrics.header).toEqual(['Metric', 'Value', 'Formula', 'Properties included']);
    expect(metrics.rows.map(r => [r[0], r[1]])).toEqual([
      ['Total properties', '5'], ['Available OTA pairs', '10'], ['Sold-out OTA pairs', '2'], ['Unknown availability', '0'],
      ['Latest capture', '8 Dec, 1:00 pm IST'], ['Total observations', '13'], ['Average listed price', '3265.38'],
      ['Average final price', '3179.17'], ['Average property discount', '100'], ['Average coupon amount', '150'],
      ['Properties priced above lowest OTA', '2']
    ]);
    const gaps = await readCsv(downloads[1].blob);
    expect(gaps.header).toEqual(['Property', 'City', 'Check-in', 'Housr final', 'Lowest competitor site', 'Lowest competitor final', 'Price gap (INR)', 'Gap %']);
    expect(gaps.rows).toEqual([
      ['Housr Koramangala', 'Bengaluru', TODAY, '4000', 'MakeMyTrip', '3000', '1000', '33.33'],
      ['Housr Banjara', 'Hyderabad', TODAY, '3150', 'MakeMyTrip', '3000', '150', '5']
    ]);
  });

  it('shows the empty state for a night without captures', async () => {
    freezeDate();
    window.sessionStorage.setItem('housr-stay-selection', JSON.stringify({ mode: 'night', night: '2026-12-03', from: '2026-11-25', to: TODAY }));
    mockApi(standardApi());
    renderWithStay(<Overview />);
    expect(await screen.findByText(/No prices saved for/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Overview metrics' })).not.toBeInTheDocument();
  });

  it('shows a retryable error when a source fails', async () => {
    freezeDate(new Date('2026-12-08T09:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ ...standardApi(), 'GET /api/pricing': { status: 502, body: { error: 'Could not reach the pricing data source.' } } });
    const { user } = renderWithStay(<Overview />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Unable to load all overview data. Retry the unavailable source.');
    mockApi(standardApi());
    await user.click(within(alert).getByRole('button', { name: 'Retry pricing' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByRole('region', { name: 'Overview metrics' })).toBeInTheDocument();
  });
});
