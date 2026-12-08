import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PropertyManagement } from '../PropertyManagement';
import { propertyRows, reviewSnapshots } from '../../test/fixtures';
import { callsTo, mockApi } from '../../test/api';
import { captureDownloads, readCsv } from '../../test/downloads';

async function setup(extra: Record<string, unknown> = {}, rows: unknown[] = propertyRows()) {
  mockApi({ 'GET /api/properties': rows, 'GET /api/reviews': reviewSnapshots(), ...extra });
  const user = userEvent.setup();
  render(<PropertyManagement />);
  await screen.findAllByRole('article');
  return user;
}

const card = (name: string) => screen.getByRole('heading', { name, level: 3 }).closest('article') as HTMLElement;
const cardNames = () => screen.queryAllByRole('article').map(a => a.querySelector('h3')?.textContent);

describe('PropertyManagement overview', () => {
  it('summarises active properties and link coverage', async () => {
    await setup();
    expect(screen.getByRole('heading', { name: '4 active properties' })).toBeInTheDocument();
    const hero = screen.getByRole('region', { name: '4 active properties' });
    expect(hero).toHaveTextContent('Housr links2 / 4');
    expect(hero).toHaveTextContent('MakeMyTrip links2 / 4');
    expect(hero).toHaveTextContent('Goibibo links1 / 4');
    expect(cardNames()).toEqual(['Housr Banjara', 'Housr Koramangala', 'Housr Vizag', 'Housr Wakad']);
    expect(within(card('Housr Wakad')).getByText('3/3 links')).toBeInTheDocument();
    expect(within(card('Housr Koramangala')).getByText('0/3 links')).toBeInTheDocument();
  });

  it('filters by view chips and search', async () => {
    const user = await setup();
    await user.click(screen.getByRole('button', { name: 'Missing links' }));
    expect(cardNames()).toEqual(['Housr Banjara', 'Housr Koramangala', 'Housr Vizag']);
    await user.click(screen.getByRole('button', { name: 'All 3 links' }));
    expect(cardNames()).toEqual(['Housr Wakad']);
    await user.click(screen.getByRole('button', { name: 'Inactive' }));
    expect(cardNames()).toEqual(['Housr Gachibowli']);
    expect(within(card('Housr Gachibowli')).getByText('Inactive')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Active' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search properties' }), 'hyder');
    expect(cardNames()).toEqual(['Housr Banjara']);
    await user.type(screen.getByRole('searchbox', { name: 'Search properties' }), 'zzz');
    expect(screen.getByText('No properties match')).toBeInTheDocument();
  });

  it('links open in a new tab with rel=noopener and show the host', async () => {
    await setup();
    const links = within(card('Housr Wakad')).getAllByRole('link');
    expect(links.map(l => l.textContent)).toEqual(['housrstays.com', 'makemytrip.com', 'goibibo.com']);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toMatch(/\bnoopener\b/);
    }
  });

  it('does not crash on a malformed link stored in the sheet', async () => {
    const rows = [{ ...propertyRows()[0], housr_url: 'housrstays.com/wakad (old)' }];
    await setup({}, rows);
    const wakad = card('Housr Wakad');
    expect(within(wakad).getAllByRole('link')).toHaveLength(2); // the bad one is not rendered as a link
    expect(within(wakad).getByText('Invalid link · edit to fix')).toHaveAttribute('title', 'housrstays.com/wakad (old)');
  });

  it('shows the empty and error states', async () => {
    mockApi({ 'GET /api/properties': [], 'GET /api/reviews': [] });
    render(<PropertyManagement />);
    expect(await screen.findByText('No properties yet')).toBeInTheDocument();
  });

  it('retries after a load error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'GET /api/properties': { status: 502, body: { error: 'down' } }, 'GET /api/reviews': [] });
    const user = userEvent.setup();
    render(<PropertyManagement />);
    expect(await screen.findByText('Properties could not be loaded.')).toBeInTheDocument();
    mockApi({ 'GET /api/properties': propertyRows() });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: '4 active properties' })).toBeInTheDocument();
  });
});

describe('PropertyManagement link validation', () => {
  it.each([
    ['https://www.goibibo.com/hotels/banjara', "This doesn't look like a MakeMyTrip link."],
    ['https://makemytrip.com.evil.io/x', "This doesn't look like a MakeMyTrip link."],
    ['https://evilmakemytrip.com/x', "This doesn't look like a MakeMyTrip link."],
    ['makemytrip.com/hotels/x', 'Not a valid link. Paste the full address starting with https://'],
    ['ftp://www.makemytrip.com/x', 'Link must start with https://'],
    ['javascript:alert(1)', 'Link must start with https://']
  ])('rejects %s', async (value, message) => {
    const user = await setup({ 'PUT /api/properties/P2': { ok: true } });
    await user.click(within(card('Housr Banjara')).getByRole('button', { name: /Edit links/ }));
    const input = screen.getByLabelText('MakeMyTrip link');
    await user.type(input, value);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(message)).toHaveAttribute('id', input.getAttribute('aria-describedby'));
    await user.click(screen.getByRole('button', { name: /Save links/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Fix the highlighted links first.');
    expect(callsTo('PUT', '/api/properties/P2')).toHaveLength(0);
  });

  it('saves valid links with a trimmed PUT body and the CSRF header', async () => {
    const user = await setup({ 'PUT /api/properties/P2': { ok: true, data: {} } });
    await user.click(within(card('Housr Banjara')).getByRole('button', { name: /Edit links/ }));
    expect(screen.getByLabelText('Housr link')).toHaveValue('https://housrstays.com/banjara');
    await user.type(screen.getByLabelText('MakeMyTrip link'), '  https://www.makemytrip.com/hotels/banjara  ');
    await user.type(screen.getByLabelText('Goibibo link'), 'https://goibibo.com/hotels/banjara');
    expect(screen.getByLabelText('Goibibo link')).not.toHaveAttribute('aria-invalid');
    await user.click(screen.getByRole('button', { name: /Save links/ }));
    expect(await screen.findByText('Links saved.')).toHaveAttribute('role', 'status');
    const [put] = callsTo('PUT', '/api/properties/P2');
    expect(put.body).toEqual({
      housr_url: 'https://housrstays.com/banjara',
      makemytrip_url: 'https://www.makemytrip.com/hotels/banjara',
      goibibo_url: 'https://goibibo.com/hotels/banjara'
    });
    expect(put.headers.get('X-Requested-With')).toBe('housr-dashboard');
    expect(put.headers.get('Content-Type')).toBe('application/json');
    await waitFor(() => expect(callsTo('GET', '/api/properties').length).toBe(2)); // reloaded
    await user.click(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(screen.queryByText('Links saved.')).not.toBeInTheDocument();
  });

  it('clears a link by saving it empty and shows API errors', async () => {
    const user = await setup({ 'PUT /api/properties/P1': { status: 400, body: { ok: false, error: 'housr_url must be a valid URL' } } });
    await user.click(within(card('Housr Wakad')).getByRole('button', { name: /Edit links/ }));
    await user.clear(screen.getByLabelText('Housr link'));
    await user.click(screen.getByRole('button', { name: /Save links/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('housr_url must be a valid URL');
    expect(callsTo('PUT', '/api/properties/P1')[0].body).toMatchObject({ housr_url: '' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(within(card('Housr Wakad')).getAllByRole('link')).toHaveLength(3);
  });
});

describe('PropertyManagement add and toggle', () => {
  it('creates a property, then saves its links', async () => {
    const user = await setup({
      'POST /api/properties': { status: 201, body: { ok: true, data: { property_id: 'P9' } } },
      'PUT /api/properties/P9': { ok: true }
    });
    await user.click(screen.getByRole('button', { name: /Add property/ }));
    expect(screen.getByRole('button', { name: /Add property/ })).toHaveAttribute('aria-expanded', 'true');
    await user.type(screen.getByLabelText('Property name'), '  Housr Hitech ');
    await user.type(screen.getByLabelText('City'), 'Hyderabad');
    await user.type(screen.getByLabelText('Housr link'), 'https://www.makemytrip.com/x');
    await user.click(screen.getByRole('button', { name: 'Create property' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Fix the highlighted links first.');
    expect(callsTo('POST', '/api/properties')).toHaveLength(0);

    await user.clear(screen.getByLabelText('Housr link'));
    await user.type(screen.getByLabelText('Housr link'), 'https://hitech.ipms247.com/book');
    await user.click(screen.getByRole('button', { name: 'Create property' }));
    expect(await screen.findByText('Housr Hitech added.')).toHaveAttribute('role', 'status');
    expect(callsTo('POST', '/api/properties')[0].body).toEqual({ property_name: 'Housr Hitech', city: 'Hyderabad' });
    expect(callsTo('POST', '/api/properties')[0].headers.get('X-Requested-With')).toBe('housr-dashboard');
    expect(callsTo('PUT', '/api/properties/P9')[0].body).toEqual({ housr_url: 'https://hitech.ipms247.com/book', makemytrip_url: '', goibibo_url: '' });
    expect(screen.queryByLabelText('Property name')).not.toBeInTheDocument();
  });

  it('skips the link update when no links are given and reports create errors', async () => {
    const user = await setup({ 'POST /api/properties': { status: 400, body: { error: 'city is required' } } });
    await user.click(screen.getByRole('button', { name: /Add property/ }));
    await user.type(screen.getByLabelText('Property name'), 'X');
    await user.type(screen.getByLabelText('City'), '   ');
    await user.click(screen.getByRole('button', { name: 'Create property' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter both a property name and a city.');
    await user.type(screen.getByLabelText('City'), 'Goa');
    await user.click(screen.getByRole('button', { name: 'Create property' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('city is required');
    expect(calls().filter(c => c.method === 'PUT')).toHaveLength(0);
  });

  it('reports when the property is created but its links fail', async () => {
    const user = await setup({
      'POST /api/properties': { status: 201, body: { ok: true, data: { property_id: 'P9' } } },
      'PUT /api/properties/P9': { status: 400, body: { error: 'goibibo_url must be a valid URL' } }
    });
    await user.click(screen.getByRole('button', { name: /Add property/ }));
    await user.type(screen.getByLabelText('Property name'), 'X');
    await user.type(screen.getByLabelText('City'), 'Goa');
    await user.type(screen.getByLabelText('Goibibo link'), 'https://goibibo.com/x');
    await user.click(screen.getByRole('button', { name: 'Create property' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Property created, but links could not be saved: goibibo_url must be a valid URL');
  });

  it('asks before deactivating and sends is_active=false', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = await setup({ 'PUT /api/properties/P1': { ok: true } });
    await user.click(within(card('Housr Wakad')).getByRole('button', { name: /Deactivate/ }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Deactivate Housr Wakad?'));
    expect(callsTo('PUT', '/api/properties/P1')).toHaveLength(0);
    await user.click(within(card('Housr Wakad')).getByRole('button', { name: /Deactivate/ }));
    expect(await screen.findByText('Property deactivated')).toHaveAttribute('role', 'status');
    expect(callsTo('PUT', '/api/properties/P1')[0].body).toEqual({ is_active: false });
  });
});

describe('PropertyManagement CSV', () => {
  it('exports the visible properties with their links', async () => {
    const downloads = captureDownloads();
    const user = await setup();
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(downloads[0].fileName).toBe('housr-properties_active.csv');
    const csv = await readCsv(downloads[0].blob);
    expect(csv.header).toEqual(['Property', 'City', 'Active', 'Housr link', 'MakeMyTrip link', 'Goibibo link', 'Created (IST)', 'Updated (IST)']);
    expect(csv.rows).toHaveLength(4);
    expect(csv.rows[3]).toEqual([
      'Housr Wakad', 'Pune', 'Yes', 'https://housrstays.com/wakad', 'https://www.makemytrip.com/hotels/wakad',
      'https://www.goibibo.com/hotels/wakad', '2026-11-01 10:00', '2026-12-01 10:15'
    ]);
    expect(screen.getByText('Downloaded 4 rows')).toHaveAttribute('role', 'status');
    await user.click(screen.getByRole('button', { name: 'Inactive' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search properties' }), 'gachi');
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    expect(downloads[1].fileName).toBe('housr-properties_inactive_search.csv');
    expect((await readCsv(downloads[1].blob)).rows).toEqual([['Housr Gachibowli', 'Hyderabad', 'No', '', '', '', '', '']]);
  });
});

function calls() {
  return [...callsTo('PUT', '/api/properties/P1'), ...callsTo('PUT', '/api/properties/P9')];
}
