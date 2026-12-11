import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CompSets } from '../CompSets';
import { StayDateProvider } from '../../hooks/useStayDate';
import { todayIST } from '../../lib/stayDate';

const NIGHT = todayIST();
const COMP_SETS = {
  competitors: [
    { comp_id: 'GGN-5-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', city: 'Gurugram', role: 'Direct product', makemytrip_url: 'https://www.makemytrip.com/hotels/a', is_active: true, baseline_rating: 4.3 },
    { comp_id: 'GGN-5-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', city: 'Gurugram', role: 'Core', makemytrip_url: 'https://www.makemytrip.com/hotels/b', is_active: true, baseline_rating: 4.7 },
    { comp_id: 'GGN-5-c', comp_set_id: 'GGN-5', competitor: 'Bloom Medicity', city: 'Gurugram', role: 'Ceiling marker', is_active: true }
  ],
  rules: [{ comp_set_id: 'GGN-5', housr_property: 'Housr 38 Medanta', floor: 1200, ceiling: 2400, target_index: 0.85, max_change_slot: 0.1 }]
};
const COMP_PRICES = [
  { captured_at: `${NIGHT} 10:10:00`, checkin: NIGHT, comp_id: 'GGN-5-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', site: 'makemytrip', after_discount: 1800, taxes: 216, final: 2016, sold_out: 'NO', rating: 4.2, ratings_count: 190 },
  { captured_at: `${NIGHT} 10:12:00`, checkin: NIGHT, comp_id: 'GGN-5-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', site: 'makemytrip', after_discount: 2000, taxes: 240, final: 2240, sold_out: 'NO' }
];
const PRICING = [
  { captured_at: `${NIGHT} 10:00:00`, checkin: NIGHT, checkout: NIGHT, property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', after_discount: 1600, taxes: 192, final: 1792, sold_out: 'NO' }
];

function mockApi(data: { compSets?: unknown; compPrices?: unknown; pricing?: unknown } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('/api/comp-sets')) return json(data.compSets ?? COMP_SETS);
    if (url.includes('/api/comp-pricing')) return json(data.compPrices ?? COMP_PRICES);
    if (url.includes('/api/pricing')) return json(data.pricing ?? PRICING);
    if (url.includes('/api/properties')) return json([{ property_id: 'p1', property_name: 'Housr 38 Medanta', city: 'Gurugram', is_active: true }]);
    if (url.includes('/api/reviews')) return json([{ property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', rating: 4.0, ratings_count: 120, reviews: [] }]);
    return json([]);
  });
}

describe('Comp Sets page', () => {
  beforeEach(() => { sessionStorage.clear(); });

  it('shows each Housr property with index, median and suggested action, and opens the detail', async () => {
    mockApi();
    render(<StayDateProvider><CompSets /></StayDateProvider>);
    const card = await screen.findByRole('button', { name: /open comp set for housr 38 medanta/i });
    // Final incl. tax by default: 1792 / median(2016, 2240) = 0.84; there is no before-tax switch.
    await waitFor(() => expect(within(card).getByText('0.84')).toBeInTheDocument());
    expect(within(card).getByText('₹2,128')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /price basis/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Before tax' })).not.toBeInTheDocument();
    expect(within(card).getByText('Hold')).toBeInTheDocument();
    // one competitor needs links (the date strip also has a "1", so read the tile itself)
    expect(screen.getByText('Competitors needing links').closest('.rounded-lg')).toHaveTextContent(/needing links\D*1\D*Add links/);

    await userEvent.click(card);
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Housr 38 Medanta');
    expect(rows[2]).toHaveTextContent('Windchime 853');
    expect(rows[2]).toHaveTextContent('−₹224 (−11%)');
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Final incl. tax', 'Before tax']));
    expect(rows[1]).toHaveTextContent('₹1,792'); expect(rows[1]).toHaveTextContent('₹1,600');
    expect(rows[2]).toHaveTextContent('₹2,016'); expect(rows[2]).toHaveTextContent('₹1,800');
    // The filters (Analysis / Manage comp sets) sit just above the competitors table.
    const filters = screen.getByRole('region', { name: 'Comp set filters' });
    const tableCard = screen.getByRole('region', { name: /housr and its competitors/i });
    expect(filters.nextElementSibling).toBe(tableCard);
    expect(screen.getByText(/Suggested:/)).toHaveTextContent('before tax');
    expect(rows[2]).toHaveTextContent('10 min from Housr');
    expect(within(table).getByText('No link')).toBeInTheDocument();
    expect(screen.getByText('Suggested action')).toBeInTheDocument();
  });

  it('a card without an index says why: Housr sold out, or the property is not in the property list', async () => {
    const compSets = {
      competitors: COMP_SETS.competitors,
      rules: [...COMP_SETS.rules, { comp_set_id: 'GGN-6', housr_property: 'Housr 46 M2K Corp', target_index: 0.85 }]
    };
    mockApi({ compSets, pricing: [{ ...PRICING[0], after_discount: null, taxes: null, final: null, sold_out: 'YES' }] });
    render(<StayDateProvider><CompSets /></StayDateProvider>);
    const sold = await screen.findByRole('button', { name: /open comp set for housr 38 medanta/i });
    await waitFor(() => expect(within(sold).getByText('Housr sold out')).toBeInTheDocument());
    expect(within(sold).getByText('Nothing to price: sold out')).toBeInTheDocument();
    expect(within(sold).queryByText('No comparison yet')).not.toBeInTheDocument();
    const missing = screen.getByRole('button', { name: /open comp set for housr 46 m2k corp/i });
    await waitFor(() => expect(within(missing).getByText('Not in property list')).toBeInTheDocument());
    expect(within(missing).getByText('Not in property list')).toHaveAttribute('title', expect.stringMatching(/Property_Master/));
  });

  it('manage view lists competitors by comp set and flags missing links', async () => {
    mockApi();
    render(<StayDateProvider><CompSets /></StayDateProvider>);
    await userEvent.click(await screen.findByRole('tab', { name: /manage comp sets/i }));
    expect(await screen.findByRole('heading', { name: /GGN-5/ })).toBeInTheDocument();
    expect(screen.getByText(/have no MakeMyTrip or Goibibo link yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /edit bloom medicity/i }));
    const input = screen.getByLabelText('MakeMyTrip hotel link');
    await userEvent.type(input, 'https://www.makemytrip.global/x');
    expect(screen.getByText(/must be a makemytrip\.com hotel page/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
