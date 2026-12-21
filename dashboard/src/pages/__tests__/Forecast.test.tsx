import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Forecast } from '../Forecast';
import { StayDateProvider } from '../../hooks/useStayDate';
import { mockApi } from '../../test/api';
import { freezeDate, TODAY } from '../../test/fixtures';
import { addDays } from '../../lib/stayDate';

const N1 = addDays(TODAY, 1);
const row = (checkin: string, site: string, captured_at: string, final: number | null, sold_out = 'NO', property = 'Housr Wakad') =>
  ({ captured_at, checkin, checkout: addDays(checkin, 1), property, city: 'Pune', site, final, sold_out });

describe('Forecast page', () => {
  it('shows 10 nights from tomorrow with the newest real price per website, and marks the cheapest', async () => {
    freezeDate();
    mockApi({
      'GET /api/pricing': [
        row(TODAY, 'housr', `${TODAY} 09:00:00`, 1111),              // tonight: not on this page
        row(N1, 'housr', `${addDays(TODAY, -1)} 09:00:00`, 2500),    // older reading loses
        row(N1, 'housr', `${TODAY} 09:05:00`, 2000),
        row(N1, 'makemytrip', `${addDays(TODAY, -1)} 09:00:00`, 1800),
        row(addDays(TODAY, 2), 'housr', `${TODAY} 09:06:00`, null, 'YES'),
        row(addDays(TODAY, 3), 'housr', `${TODAY} 09:07:00`, null),
        row(addDays(TODAY, 4), 'housr', `${TODAY} 09:07:30`, 3000),  // the only price: nothing to compare
        row(addDays(TODAY, 11), 'housr', `${TODAY} 09:08:00`, 9999)  // past the 10th night
      ],
      'GET /api/properties': [{
        property_id: 'p1', property_name: 'Housr Wakad', city: 'Pune', is_active: true,
        housr_url: 'https://housrstays.com/w', makemytrip_url: 'https://www.makemytrip.com/hotels/w'
      }]
    });
    render(<StayDateProvider><Forecast /></StayDateProvider>);

    const cells = async (site: string) =>
      within((await screen.findByRole('rowheader', { name: site })).closest('tr')!).getAllByRole('cell');
    await screen.findByText('₹2,000');
    expect(screen.getAllByRole('columnheader')).toHaveLength(11);

    const ours = await cells('Our site');
    expect(ours).toHaveLength(10);
    expect(ours.slice(0, 4).map(c => c.querySelector('b')!.textContent)).toEqual(['₹2,000', 'Sold out', 'No price', '₹3,000']);
    expect(ours[0]).toHaveTextContent(/9:05/);
    expect(ours[0]).not.toHaveAttribute('data-cheapest');

    expect(ours[3]).toHaveTextContent('₹3,000');
    expect(ours[3]).not.toHaveAttribute('data-cheapest');
    expect(ours[4]).toHaveTextContent('Not checked');

    const mmt = await cells('MakeMyTrip');
    expect(mmt[0]).toHaveAttribute('data-cheapest', 'true');
    expect(mmt[0]).toHaveTextContent('7 Dec');
    // Sold out on our site is not copied to MakeMyTrip: only real readings are shown.
    expect(mmt[1]).toHaveTextContent('Not checked');
    // No Goibibo page for this property.
    expect((await cells('Goibibo'))[0]).toHaveTextContent('Not listed');
    expect(screen.queryByText('₹1,111')).toBeNull();
    expect(screen.queryByText('₹9,999')).toBeNull();
  });
});
