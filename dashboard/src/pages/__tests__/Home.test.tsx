import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Home } from '../Home';
import { StayDateProvider } from '../../hooks/useStayDate';
import { PropertyFilterProvider } from '../../hooks/usePropertyFilter';
import { mockApi } from '../../test/api';
import { freezeDate, ratingHistory, reviewLog, reviewSnapshots, TODAY } from '../../test/fixtures';
import { addDays } from '../../lib/stayDate';
import { nameList, nearbyStatus, shortName, type HotelLine } from '../../lib/homeBoard';
import type { Competitor } from '../../lib/compAnalytics';

const NIGHT = TODAY;
const at = (time: string) => `${NIGHT} ${time}`;
const out = addDays(NIGHT, 1);

// The same night as the Prices / Competitors tab tests, so the numbers can be compared with them.
const PRICING = [
  // Medanta: our site ₹1,900, MakeMyTrip ₹1,792 (lowest), Goibibo ₹1,850.
  { captured_at: at('09:00:00'), checkin: NIGHT, checkout: out, property: 'Housr 38 Medanta', city: 'Gurugram', site: 'housr', final: 1900, sold_out: 'NO' },
  { captured_at: at('10:00:00'), checkin: NIGHT, checkout: out, property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', final: 1792.4, sold_out: 'NO' },
  { captured_at: at('10:05:00'), checkin: NIGHT, checkout: out, property: 'Housr 38 Medanta', city: 'Gurugram', site: 'goibibo', final: 1850, sold_out: 'NO' },
  // Wakad: our site ₹2,000 (lowest), MakeMyTrip ₹3,000, Goibibo not read.
  { captured_at: at('09:30:00'), checkin: NIGHT, checkout: out, property: 'Housr Wakad', city: 'Pune', site: 'housr', final: 2000, sold_out: 'NO' },
  { captured_at: at('09:40:00'), checkin: NIGHT, checkout: out, property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', final: 3000, sold_out: 'NO' }
];
const PROPERTIES = [
  { property_id: 'p2', property_name: 'Housr Wakad', city: 'Pune', is_active: true },
  { property_id: 'p1', property_name: 'Housr 38 Medanta', city: 'Gurugram', is_active: true }
];
const COMP_SETS = {
  competitors: [
    { comp_id: 'G-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', city: 'Gurugram', locality: 'Sector 38', makemytrip_url: 'https://www.makemytrip.com/hotels/a', is_active: true },
    { comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', city: 'Gurugram', is_active: true },
    { comp_id: 'G-c', comp_set_id: 'GGN-5', competitor: 'Closed Hotel', city: 'Gurugram', is_active: false },
    { comp_id: 'P-a', comp_set_id: 'PNQ-1', competitor: 'Wakad Inn', city: 'Pune', is_active: true }
  ],
  rules: [
    { comp_set_id: 'GGN-5', housr_property: 'Housr 38 Medanta' },
    { comp_set_id: 'PNQ-1', housr_property: 'Housr Wakad' }
  ]
};
const COMP_PRICES = [
  { captured_at: at('10:10:00'), checkin: NIGHT, comp_id: 'G-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', site: 'makemytrip', final: 1680, sold_out: 'NO' },
  { captured_at: at('10:12:00'), checkin: NIGHT, comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', site: 'makemytrip', final: 2240, sold_out: 'NO' },
  { captured_at: at('10:14:00'), checkin: NIGHT, comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', site: 'goibibo', sold_out: 'YES' },
  { captured_at: at('10:16:00'), checkin: NIGHT, comp_id: 'P-a', comp_set_id: 'PNQ-1', competitor: 'Wakad Inn', site: 'makemytrip', final: 3400, sold_out: 'NO' }
];
// Medanta: 0 empty + 10 sold (sold out) at ₹1,232. Wakad: 5 empty + 30 sold, last sold the night before at ₹1,700.
const ROOMS = {
  available: [['Property', 'City', 'Total', 'Rates', '12-8'], ['Housr 38 Medanta', 'Gurugram', '0', '1450', '0'], ['Housr Wakad', 'Pune', '5', '1850', '5']],
  sold: [['Property', 'City', '8.Dec'], ['Housr 38 Medanta', 'Gurugram', '10'], ['Housr Wakad', 'Pune', '30']],
  price: [['Property', 'City', '7/12/2026', '8/12/2026'], ['Housr 38 Medanta', 'Gurugram', '1190', '1,232'], ['Housr Wakad', 'Pune', '1700', '']]
};

function renderHome(rooms: unknown = ROOMS) {
  freezeDate();
  mockApi({
    'GET /api/room-availability': () => (rooms ? { status: 200, body: rooms } : { status: 502, body: { error: 'Upstream unavailable' } }),
    'GET /api/pricing': PRICING,
    'GET /api/properties': PROPERTIES,
    'GET /api/comp-sets': COMP_SETS,
    'GET /api/comp-pricing': COMP_PRICES,
    'GET /api/reviews': reviewSnapshots(TODAY),
    'GET /api/reviews/log': reviewLog(TODAY),
    'GET /api/ratings/history': ratingHistory(TODAY)
  });
  const user = userEvent.setup();
  const opened: string[] = [];
  render(<StayDateProvider><PropertyFilterProvider><Home onOpenPage={page => opened.push(page)} /></PropertyFilterProvider></StayDateProvider>);
  return { user, opened };
}

const rowOf = (name: string) => screen.getByRole('button', { name: `${name}: show details` });
const tile = (label: string) => screen.getByText(label, { selector: '.hb-k-l' }).closest<HTMLElement>('.hb-kpi')!;
const board = (name: string) => screen.getByRole('region', { name: new RegExp(`^${name}:`) });

describe('Home ("Tonight")', () => {
  it('counts the night in four tiles and names the exceptions', async () => {
    renderHome();
    expect(await screen.findByRole('heading', { level: 1, name: 'Tonight' })).toBeInTheDocument();
    await waitFor(() => expect(tile('Our website is cheapest')).toHaveTextContent('1of 2'));
    expect(tile('Our website is cheapest')).toHaveTextContent('Not cheapest:38 Medanta');
    // Medanta: ₹1,792 on MakeMyTrip against ₹1,680 and ₹2,240. Wakad: ₹3,000 against ₹3,400.
    await waitFor(() => expect(tile('Cheaper than nearby hotels')).toHaveTextContent('1of 2'));
    expect(tile('Cheaper than nearby hotels')).toHaveTextContent('Not cheapest:38 Medanta');
    await waitFor(() => expect(tile('Rooms sold')).toHaveTextContent('40of 45'));
    expect(tile('Rooms sold')).toHaveTextContent('89% sold · 5 empty');
    expect(tile('Rooms sold')).toHaveTextContent('Sold out:38 Medanta');
    expect(tile('Guest rating')).toHaveTextContent('out of 5');
  });

  it('shows one row per property: three site prices with the lowest in green, nearby hotels, rooms', async () => {
    renderHome();
    await screen.findByRole('heading', { level: 1, name: 'Tonight' });
    await waitFor(() => expect(rowOf('Housr 38 Medanta')).toHaveTextContent('₹1,792'));
    const rows = screen.getAllByRole('button', { name: /: show details$/ });
    expect(rows.map(r => r.querySelector('.hb-nm b')?.textContent)).toEqual(['Housr Wakad', 'Housr 38 Medanta']);

    const medanta = rowOf('Housr 38 Medanta');
    expect([...medanta.querySelectorAll('.hb-c-p')].map(c => c.textContent)).toEqual(['₹1,900', '₹1,792', '₹1,850']);
    expect(medanta.querySelector('[data-low]')).toHaveTextContent('₹1,792');
    await waitFor(() => expect(medanta).toHaveTextContent('1 hotel cheaper'));
    // Sold out still says how many rooms were sold.
    await waitFor(() => expect(medanta.querySelector('.hb-c-rooms')).toHaveTextContent('10 of 10Sold out'));

    const wakad = rowOf('Housr Wakad');
    // Goibibo was not read: the same estimate from MakeMyTrip as the Prices tab, in words.
    expect([...wakad.querySelectorAll('.hb-c-p')].map(c => c.textContent)).toEqual(['₹2,000', '₹3,000', 'about ₹2,640–3,690']);
    expect(wakad.querySelector('[data-low]')).toHaveTextContent('₹2,000');
    expect(wakad).toHaveTextContent('We are cheapest');
    expect(wakad).toHaveTextContent('30 of 35');
    // ARR = the average price the rooms sold at; Wakad's is from the night before, so it says which.
    expect(medanta.querySelector('.hb-c-arr')).toHaveTextContent('₹1,232');
    expect(wakad.querySelector('.hb-c-arr')).toHaveTextContent('₹1,700on 7 Dec');
    // Guest rating out of 5 under the name (newest Reviews-sheet snapshot per site); a site never read shows a dash.
    expect(wakad.querySelector('.hb-rt')).toHaveTextContent('MMT4.2Goibibo3.1Google3.8');
    expect(wakad.querySelector('.hb-rt')).toHaveAttribute('aria-label', 'Guest rating out of 5: MakeMyTrip 4.2, Goibibo 3.1, Google 3.8');
    expect(medanta.querySelector('.hb-rt')).toHaveTextContent('MMT—Goibibo—Google—');
  });

  it('a click shows that property on the right: prices, nearby hotels on both sites, rooms', async () => {
    const { user } = renderHome();
    await screen.findByRole('heading', { level: 1, name: 'Tonight' });
    // The first property is open to begin with.
    const first = await screen.findByRole('region', { name: /^Housr Wakad:/ });
    await waitFor(() => expect(first).toHaveTextContent('Average price of sold rooms₹1,700 on Mon, 7 Dec'));
    expect(rowOf('Housr Wakad')).toHaveAttribute('aria-current', 'true');

    await user.click(rowOf('Housr 38 Medanta'));
    const panel = board('Housr 38 Medanta');
    expect(rowOf('Housr 38 Medanta')).toHaveAttribute('aria-current', 'true');
    expect(within(panel).getByRole('heading', { level: 2, name: 'Housr 38 Medanta' })).toBeInTheDocument();
    expect(panel).toHaveTextContent('MakeMyTrip cheapest');
    const chips = [...panel.querySelectorAll('.hb-chip')].map(c => c.textContent);
    expect(chips).toEqual(['Housr website₹1,900₹108 more', 'MakeMyTrip₹1,792Cheapest', 'Goibibo₹1,850₹58 more']);

    // MakeMyTrip and Goibibo side by side, no switch: us on top, then the hotels by MakeMyTrip price.
    const nearby = within(panel).getByRole('group', { name: /nearby hotels/i });
    expect([...nearby.querySelectorAll('.hb-nr-head span')].map(h => h.textContent)).toEqual(['Hotel', 'MakeMyTrip', 'Goibibo']);
    const lines = [...nearby.querySelectorAll('.hb-nr:not(.hb-nr-head)')];
    expect(lines.map(l => l.textContent)).toEqual([
      'HousrUs₹1,792₹1,850',
      'Windchime 853₹1,680₹1,480–2,070estimate',   // Goibibo not read: estimated from MakeMyTrip
      'Gill Comfort Inn₹2,240Sold out'
    ]);
    // Green = the lowest price in each column among that night's real prices.
    expect([...nearby.querySelectorAll('[data-low]')].map(c => c.textContent)).toEqual(['₹1,850', '₹1,680']);
    expect(within(panel).queryByRole('button', { name: 'Goibibo' })).not.toBeInTheDocument();
    expect(panel).not.toHaveTextContent('Closed Hotel');
    expect(panel).toHaveTextContent('1 hotel cheaper');

    expect(panel).toHaveTextContent('100% sold');
    expect([...panel.querySelectorAll('.hb-tiles:not(.hb-tiles-3) .hb-tile')].map(t => t.textContent)).toEqual(['Total10', 'Sold10', 'Empty0', 'Average price of sold rooms₹1,232']);
  });

  it('a hotel and "Price details" open their panels', async () => {
    const { user } = renderHome();
    await user.click(await screen.findByRole('button', { name: 'Housr 38 Medanta: show details' }));
    const panel = board('Housr 38 Medanta');
    await waitFor(() => expect(panel.querySelectorAll('.hb-nr:not(.hb-nr-head)')).toHaveLength(3));

    await user.click(within(panel).getByRole('button', { name: 'Windchime 853: see more' }));
    expect(screen.getByRole('dialog', { name: 'Windchime 853' })).toHaveTextContent('near Housr 38 Medanta');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await user.click(within(panel).getByRole('button', { name: 'Price details' }));
    expect(screen.getByRole('dialog', { name: 'Housr 38 Medanta' })).toHaveTextContent('How the price is made');
  });

  it('the search box narrows the list; "Reviews" opens the Reviews table for that property', async () => {
    const { user, opened } = renderHome();
    await screen.findByRole('button', { name: 'Housr 38 Medanta: show details' });
    await user.type(screen.getByRole('searchbox', { name: 'Search a property' }), 'gurug');
    expect(screen.getAllByRole('button', { name: /: show details$/ })).toHaveLength(1);
    // The tiles still count every property.
    expect(tile('Our website is cheapest')).toHaveTextContent('1of 2');
    await user.click(within(board('Housr 38 Medanta')).getByRole('button', { name: 'Reviews' }));
    expect(opened).toEqual(['reviews']);
  });

  it('without the bookings sheet the prices still show', async () => {
    renderHome(null);
    await waitFor(() => expect(rowOf('Housr 38 Medanta')).toHaveTextContent('₹1,792'));
    await waitFor(() => expect(board('Housr Wakad')).toHaveTextContent('Rooms could not be loaded.'));
    expect(rowOf('Housr 38 Medanta').querySelector('.hb-c-arr')).toHaveTextContent('—');
    expect(tile('Rooms sold')).toHaveTextContent('—');
  });
});

describe('homeBoard helpers', () => {
  const hotel = (cells: HotelLine['cells'], from: HotelLine['from'] = [null, null]): HotelLine => ({ competitor: {} as Competitor, cells, from });
  const price = (amount: number) => ({ kind: 'price' as const, amount });
  const none = { kind: 'none' as const };

  it('counts only hotels with a real price for that night', () => {
    const hotels = [hotel([price(900), none]), hotel([price(1500), none]), hotel([price(800), none], ['2026-12-07', null]), hotel([{ kind: 'sold_out' }, none])];
    expect(nearbyStatus(price(1000), hotels, 0)).toEqual({ kind: 'cheaper', count: 1, of: 2 });
    expect(nearbyStatus(price(900), hotels, 0)).toEqual({ kind: 'cheapest', of: 2 });
    expect(nearbyStatus(price(1000), hotels, 1)).toEqual({ kind: 'unknown' });
    // We are sold out: shown as such (with the 2 hotels that have a price tonight), not "Not checked".
    expect(nearbyStatus({ kind: 'sold_out' }, hotels, 0)).toEqual({ kind: 'sold_out', open: 2 });
    expect(nearbyStatus(price(1000), [], 0)).toEqual({ kind: 'none' });
  });

  it('shortens names for the tiles', () => {
    expect(shortName('Housr 49 Spaze IT')).toBe('49 Spaze IT');
    expect(shortName('Housr Coliving South City-I')).toBe('South City-I');
    expect(shortName('Housr Homes South City 1')).toBe('Homes South City 1');
    expect(shortName('HSR-1')).toBe('HSR-1');
    expect(nameList(['Housr Wakad', 'Vizag', 'HSR-1', 'Housr Q City'])).toBe('Wakad, Vizag +2 more');
  });
});
