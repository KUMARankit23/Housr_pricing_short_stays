import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SimplePrices } from '../SimplePrices';
import { SimpleCompetitors } from '../SimpleCompetitors';
import { SimpleReviews } from '../SimpleReviews';
import { StayDateProvider } from '../../hooks/useStayDate';
import { PropertyFilterProvider } from '../../hooks/usePropertyFilter';
import { mockApi } from '../../test/api';
import { freezeDate, ratingHistory, reviewLog, reviewSnapshots, TODAY } from '../../test/fixtures';
import { addDays } from '../../lib/stayDate';

const NIGHT = TODAY;
const LAST = addDays(TODAY, -1);
const at = (day: string, time: string) => `${day} ${time}`;

const PRICING = [
  // Medanta tonight: our site ₹1,900 (with a breakdown), MakeMyTrip ₹1,792 (cheapest), Goibibo ₹1,850.
  { captured_at: at(NIGHT, '09:00:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr 38 Medanta', city: 'Gurugram', site: 'housr', listed: 2200, after_discount: 1800, coupon_amount: 100, taxes: 200, final: 1900, sold_out: 'NO' },
  // An older MakeMyTrip price for the same night: the newer one wins.
  { captured_at: at(NIGHT, '08:00:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', final: 2500, sold_out: 'NO' },
  { captured_at: at(NIGHT, '10:00:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', listed: 2000, after_discount: 1600, taxes: 192, final: 1792.4, sold_out: 'NO' },
  { captured_at: at(NIGHT, '10:05:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr 38 Medanta', city: 'Gurugram', site: 'goibibo', final: 1850, sold_out: 'NO' },
  // Last night
  { captured_at: at(LAST, '10:00:00'), checkin: LAST, checkout: NIGHT, property: 'Housr 38 Medanta', city: 'Gurugram', site: 'makemytrip', final: 1700, sold_out: 'NO' },
  // Wakad tonight: sold out on our site, ₹3,000 on MakeMyTrip, nothing on Goibibo.
  { captured_at: at(NIGHT, '09:30:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr Wakad', city: 'Pune', site: 'housr', sold_out: 'YES' },
  { captured_at: at(NIGHT, '09:40:00'), checkin: NIGHT, checkout: addDays(NIGHT, 1), property: 'Housr Wakad', city: 'Pune', site: 'makemytrip', final: 3000, sold_out: 'NO' }
];
const PROPERTIES = [
  { property_id: 'p2', property_name: 'Housr Wakad', city: 'Pune', is_active: true },
  { property_id: 'p1', property_name: 'Housr 38 Medanta', city: 'Gurugram', is_active: true,
    makemytrip_url: 'https://www.makemytrip.com/hotels/medanta', goibibo_url: 'javascript:alert(1)' }
];
const COMP_SETS = {
  competitors: [
    { comp_id: 'G-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', city: 'Gurugram', locality: 'Sector 38', product: 'Business hotel', why: 'Same street, same guests', makemytrip_url: 'https://www.makemytrip.com/hotels/a', is_active: true, baseline_rating: 4.3 },
    { comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', city: 'Gurugram', is_active: true },
    { comp_id: 'G-c', comp_set_id: 'GGN-5', competitor: 'Closed Hotel', city: 'Gurugram', is_active: false }
  ],
  rules: [{ comp_set_id: 'GGN-5', housr_property: 'Housr 38 Medanta' }]
};
const COMP_PRICES = [
  { captured_at: at(NIGHT, '10:10:00'), checkin: NIGHT, comp_id: 'G-a', comp_set_id: 'GGN-5', competitor: 'Windchime 853', site: 'makemytrip', listed: 2100, after_discount: 1500, taxes: 180, final: 1680, sold_out: 'NO', rating: 4.2, ratings_count: 190 },
  { captured_at: at(NIGHT, '10:12:00'), checkin: NIGHT, comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', site: 'makemytrip', final: 2240, sold_out: 'NO' },
  { captured_at: at(NIGHT, '10:14:00'), checkin: NIGHT, comp_id: 'G-b', comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn', site: 'goibibo', sold_out: 'YES' }
];

// Our rooms for TODAY (8 Dec 2026), as the backend sends them: Medanta 0 available + 10 sold, Wakad 5 + 30.
type Rooms = { available: string[][]; sold: string[][]; price?: string[][] };
let ROOMS: Rooms | null = null;
const AVAIL_HEAD = ['Property', 'City', 'Total', 'Rates', '12-8'];
const SOLD_HEAD = ['Property', 'City', '8.Dec'];
const ROOMS_TODAY: Rooms = {
  available: [AVAIL_HEAD, ['Housr 38 Medanta', 'Gurugram', '0', '1450', '0'], ['Housr Wakad', 'Pune', '5', '1850', '5']],
  sold: [SOLD_HEAD, ['Housr 38 Medanta', 'Gurugram', '10'], ['Housr Wakad', 'Pune', '30']],
  price: [['Property', 'City', '7/12/2026', '8/12/2026'], ['Housr 38 Medanta', 'Gurugram', '1190', '1,232'], ['Housr Wakad', 'Pune', '1700', '']]
};

function renderPage(page: React.ReactNode, rooms: Rooms | null = ROOMS_TODAY) {
  freezeDate();
  ROOMS = rooms;
  mockApi({
    'GET /api/room-availability': () => (ROOMS ? { status: 200, body: ROOMS } : { status: 502, body: { error: 'Upstream unavailable' } }),
    'GET /api/pricing': PRICING,
    'GET /api/properties': PROPERTIES,
    'GET /api/comp-sets': COMP_SETS,
    'GET /api/comp-pricing': COMP_PRICES,
    'GET /api/reviews': reviewSnapshots(TODAY),
    'GET /api/reviews/log': reviewLog(TODAY),
    'GET /api/ratings/history': ratingHistory(TODAY)
  });
  const user = userEvent.setup();
  render(<StayDateProvider><PropertyFilterProvider>{page}</PropertyFilterProvider></StayDateProvider>);
  return user;
}

const rowOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}: see`) }).closest('tr')!;

describe('Prices tab', () => {
  it('shows each property in the agreed order, whole rupees, the newest price, and marks the cheapest', async () => {
    renderPage(<SimplePrices />);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /: see more$/ })).toHaveLength(2));
    // The agreed order (lib/portfolio) puts Wakad first.
    expect(screen.getAllByRole('button', { name: /: see more$/ }).map(b => b.textContent)).toEqual([
      expect.stringContaining('Housr Wakad'), expect.stringContaining('Housr 38 Medanta')
    ]);
    const medanta = rowOf('Housr 38 Medanta');
    const cells = within(medanta).getAllByRole('cell');
    expect(cells.map(c => c.textContent)).toEqual(['₹1,900', '₹1,792Cheapest', '₹1,850']);
    const wakad = rowOf('Housr Wakad');
    // Sold out says where and when it was seen. Sold out on our own website = sold out on every
    // site: MakeMyTrip's ₹3,000 and the Goibibo estimate both become "Sold out per our site".
    expect(within(wakad).getAllByRole('cell').map(c => c.textContent)).toEqual([
      'Sold outseen on our site · 9:30 am', 'Sold outper our site · 9:30 am', 'Sold outper our site · 9:30 am'
    ]);
    // The latest stars under the name: MakeMyTrip, Goibibo and Google (rating only).
    await waitFor(() => expect(within(wakad).getByTitle('Google: 3.8 out of 5 stars')).toBeInTheDocument());
    expect(within(wakad).getByTitle('MakeMyTrip: 4.2 out of 5 stars')).toBeInTheDocument();
    expect(within(wakad).getByTitle('Goibibo: 3.1 out of 5 stars')).toBeInTheDocument();
    expect(within(medanta).queryByTitle(/out of 5 stars/)).toBeNull();
  });

  it('a click opens the details: price parts, last 7 nights (clickable), safe links; Esc closes', async () => {
    const user = renderPage(<SimplePrices />);
    const open = await screen.findByRole('button', { name: 'Housr 38 Medanta: see more' });
    await user.click(open);
    const panel = screen.getByRole('dialog', { name: 'Housr 38 Medanta' });
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    const parts = within(panel).getAllByRole('table')[0];
    const line = (label: string) => within(parts).getByRole('rowheader', { name: label }).closest('tr')!.textContent;
    expect(line('Room price')).toBe('Room price₹2,200₹2,000—');
    expect(line('Coupon off')).toBe('Coupon off− ₹100——');
    expect(line('Total for 1 night')).toBe('Total for 1 night₹1,900₹1,792₹1,850');

    const nights = within(panel).getAllByRole('table')[1];
    const lastNight = within(nights).getAllByRole('row')[2];
    expect(lastNight).toHaveTextContent('₹1,700');
    await user.click(within(lastNight).getByRole('button'));
    // The whole page moves to that night
    expect(within(nights).getAllByRole('button')[0]).toHaveAttribute('aria-current', 'date');

    // Only https links are offered (the javascript: link is dropped)
    const links = within(panel).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://www.makemytrip.com/hotels/medanta');
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0].getAttribute('rel')).toMatch(/noopener/);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();
  });

  it('keeps Tab inside the panel', async () => {
    const user = renderPage(<SimplePrices />);
    await user.click(await screen.findByRole('button', { name: 'Housr Wakad: see more' }));
    const close = screen.getByRole('button', { name: 'Close' });
    await user.tab({ shift: true });
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    expect(close).not.toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
  });
});

describe('Competitors tab', () => {
  it('shows us on top and the active nearby hotels, cheapest per column in green', async () => {
    renderPage(<SimpleCompetitors />);
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
    const rows = within(card).getAllByRole('row').slice(1);
    // The name of each hotel, then its latest stars (hidden full names are for screen readers).
    const names = rows.map(r => r.querySelector('th')?.textContent?.replace(/(MMT|Goibibo)?(MakeMyTrip|Goibibo)\d\.\d out of 5 stars/g, ''));
    expect(names).toEqual(['Housr 38 MedantaUs', 'Windchime 853', 'Gill Comfort Inn']);
    // "Our website" box in our row only (₹1,900: not the lowest of ours, MakeMyTrip is ₹1,792); hotels' box is empty.
    expect(within(card).getByRole('columnheader', { name: 'Our website' })).toBeInTheDocument();
    expect(within(rows[0]).getAllByRole('cell').map(c => c.textContent)[0]).toBe('₹1,900');
    expect(within(rows[0]).queryByText('Lowest of ours')).not.toBeInTheDocument();
    expect(within(rows[1]).getAllByRole('cell')[0]).toHaveTextContent('Not applicable');
    expect(within(rows[1]).getByTitle('MakeMyTrip: 4.2 out of 5 stars')).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('₹1,792');
    expect(rows[1]).toHaveTextContent('₹1,680Cheapest');
    expect(rows[2]).toHaveTextContent('Sold out');
    expect(within(card).queryByText('Closed Hotel')).not.toBeInTheDocument();
  });

  it('shows our rooms total, available, sold and ARR that night, with Sold out at 0 available', async () => {
    renderPage(<SimpleCompetitors />);
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    const rooms = await within(card).findByRole('group', { name: /our rooms on/i });
    expect(rooms).toHaveTextContent(/Total\s*10/);
    expect(rooms).toHaveTextContent(/Available\s*0/);
    expect(rooms).toHaveTextContent(/Sold\s*10/);
    expect(rooms).toHaveTextContent(/ARR\s*₹1,232/);
    expect(within(rooms).getByText('Sold out')).toBeInTheDocument();
    expect(rooms).not.toHaveTextContent(/revenue/i);
    // The prices table is unchanged.
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
  });

  it('rooms left is not sold out', async () => {
    renderPage(<SimpleCompetitors />, { ...ROOMS_TODAY, available: [AVAIL_HEAD, ['Housr 38 Medanta', 'Gurugram', '9', '1450', '9']] });
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    const rooms = await within(card).findByRole('group', { name: /our rooms on/i });
    expect(rooms).toHaveTextContent(/Total\s*19/);
    expect(rooms).toHaveTextContent(/Available\s*9/);
    expect(rooms).toHaveTextContent(/Sold\s*10/);
    expect(within(rooms).queryByText('Sold out')).not.toBeInTheDocument();
  });

  it('a night the sheet does not have says so, and never shows a made-up 0', async () => {
    sessionStorage.setItem('housr-stay-selection', JSON.stringify({ mode: 'night', night: addDays(TODAY, 5) }));
    renderPage(<SimpleCompetitors />);
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    expect(await within(card).findByText(/not in the bookings sheet/i)).toBeInTheDocument();
    expect(within(card).queryByRole('group', { name: /our rooms on/i })).not.toBeInTheDocument();
    sessionStorage.clear();
  });

  it('a change in the sheet shows when the page re-checks (here: coming back to the tab)', async () => {
    renderPage(<SimpleCompetitors />);
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    const band = () => within(card).getByRole('group', { name: /our rooms on/i });
    await waitFor(() => expect(within(band()).getByText('Sold out')).toBeInTheDocument());
    ROOMS = { available: [AVAIL_HEAD, ['Housr 38 Medanta', 'Gurugram', '3', '1450', '3']], sold: [SOLD_HEAD, ['Housr 38 Medanta', 'Gurugram', '7']] };
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(band()).toHaveTextContent(/Available\s*3/));
    expect(band()).toHaveTextContent(/Sold\s*7/);
    expect(within(band()).queryByText('Sold out')).not.toBeInTheDocument();
  });

  it('room availability failing leaves the prices untouched', async () => {
    renderPage(<SimpleCompetitors />, null);
    const card = await screen.findByRole('region', { name: 'Housr 38 Medanta and nearby hotels' });
    expect(await screen.findByText(/our rooms could not be loaded/i)).toBeInTheDocument();
    expect(within(card).queryByRole('group', { name: /our rooms on/i })).not.toBeInTheDocument();
    await waitFor(() => expect(within(card).getAllByRole('row')).toHaveLength(4));
  });

  it('a hotel not read for the chosen night shows its last reading with the date, greyed, never as cheapest', async () => {
    sessionStorage.setItem('housr-stay-selection', JSON.stringify({ mode: 'night', night: addDays(TODAY, 1) }));
    renderPage(<SimpleCompetitors />);
    // Tomorrow has no readings at all: Windchime's MakeMyTrip price of tonight (₹1,680) is its last one.
    const row = (await screen.findByRole('button', { name: /^Windchime 853: see/ })).closest('tr')!;
    await waitFor(() => expect(within(row).getByText('₹1,680')).toBeInTheDocument());
    expect(within(row).getByText(/^from /)).toBeInTheDocument();
    expect(within(row).queryByText('Cheapest')).not.toBeInTheDocument();
    expect(within(row).getByText('₹1,680').closest('.price-tag')).toHaveAttribute('data-muted');
    sessionStorage.clear();
  });

  it('a hotel opens its details; our own row opens the price details', async () => {
    const user = renderPage(<SimpleCompetitors />);
    await user.click(await screen.findByRole('button', { name: 'Windchime 853: see more' }));
    const panel = screen.getByRole('dialog', { name: 'Windchime 853' });
    expect(panel).toHaveTextContent('Sector 38, Gurugram · near Housr 38 Medanta');
    expect(panel).toHaveTextContent('4.2 / 5 · 190 guests');
    expect(panel).toHaveTextContent('Same street, same guests');
    expect(within(panel).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['https://www.makemytrip.com/hotels/a']);
    await user.click(within(panel).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Housr 38 Medanta: see more' }));
    expect(screen.getByRole('dialog', { name: 'Housr 38 Medanta' })).toHaveTextContent('How the price is made');
  });
});

describe('Reviews tab', () => {
  it('shows stars for the chosen day, and older days from the history', async () => {
    const user = renderPage(<SimpleReviews />);
    await waitFor(() => expect(rowOf('Housr Wakad')).toHaveTextContent('4.2 / 5765 guests'));
    expect(rowOf('Housr Wakad')).toHaveTextContent('3.8 / 5401 guests');
    // A week back the history had 4.1 (MakeMyTrip) and 3.7 (Goibibo)
    for (let i = 0; i < 7; i++) await user.click(screen.getByRole('button', { name: 'Day before' }));
    await waitFor(() => expect(rowOf('Housr Wakad')).toHaveTextContent('4.1 / 5750 guests'));
    expect(rowOf('Housr Wakad')).toHaveTextContent('3.7 / 5390 guests');
  });

  it('a click shows what guests wrote, as plain text', async () => {
    const user = renderPage(<SimpleReviews />);
    await user.click(await screen.findByRole('button', { name: 'Housr Wakad: see reviews' }));
    const panel = screen.getByRole('dialog', { name: 'Housr Wakad' });
    const comments = within(panel).getAllByRole('listitem');
    expect(comments.length).toBeGreaterThanOrEqual(3);
    expect(panel).toHaveTextContent('Clean rooms');
    // Review text is shown as text, never as HTML
    expect(comments.some(li => li.querySelector('img, script'))).toBe(false);
  });
});
