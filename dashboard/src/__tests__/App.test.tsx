import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { freezeDate, standardApi } from '../test/fixtures';
import { callsTo, mockApi } from '../test/api';
import { HOME_PAGE, MAIN_TABS, MORE_PAGES, PAGES, type PageId } from '../lib/pageMeta';

const title = (id: PageId) => PAGES[id].title;
/** Home's heading is the night: the tests run on "tonight". */
const HOME_TITLE = 'Tonight';
/** The list of other pages in the sidebar (open it with the More button first). */
const moreList = () => within(screen.getByRole('navigation', { name: 'More pages' }).querySelector<HTMLElement>('.hb-morelist')!);
const pageLink = (id: PageId) => moreList().getByRole('button', { name: new RegExp(`^${PAGES[id].label}`) });

function setup(api: Record<string, unknown> = standardApi()) {
  freezeDate();
  mockApi(api);
  const user = userEvent.setup();
  render(<App />);
  return user;
}

describe('App authentication states', () => {
  it('shows sign-in when there is no session', async () => {
    setup({ 'GET /api/auth/me': { status: 401, body: { error: 'Unauthorized' } } });
    expect(await screen.findByLabelText('ID')).toBeInTheDocument();
  });

  it('shows a retryable error when the session check fails', async () => {
    const user = setup({ 'GET /api/auth/me': { status: 503, body: { error: 'Service is not configured yet.' } } });
    expect(await screen.findByText('Unable to load')).toBeInTheDocument();
    expect(screen.getByText('The server is not set up yet. Ask the admin to check the backend settings.')).toBeInTheDocument();
    mockApi(standardApi());
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 1, name: HOME_TITLE })).toBeInTheDocument();
  });

  it('signs in with ID and password in one step and lands on Home', async () => {
    let authed = false;
    const user = setup({
      ...standardApi(),
      'GET /api/auth/me': () => (authed ? { body: { user_id: 'housr-admin' } } : { status: 401, body: {} }),
      'POST /api/auth/login': () => { authed = true; return { body: { ok: true, message: 'Signed in' } }; }
    });
    await user.type(await screen.findByLabelText('ID'), 'housr-admin');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.queryByText(/authenticator/i)).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: HOME_TITLE })).toBeInTheDocument();
    expect(window.location.hash).toBe(`#${HOME_PAGE}`);
  });

  it('returns to sign-in when a data call gets 401 (expired session)', async () => {
    let expired = false;
    setup({
      ...standardApi(),
      'GET /api/auth/me': () => (expired ? { status: 401, body: {} } : { body: { user_id: 'housr-admin' } }),
      'GET /api/pricing': () => { expired = true; return { status: 401, body: { error: 'Unauthorized' } }; }
    });
    expect(await screen.findByLabelText('ID')).toBeInTheDocument();
  });

  it('signs out', async () => {
    let signedOut = false;
    const user = setup({
      ...standardApi(),
      'GET /api/auth/me': () => (signedOut ? { status: 401, body: {} } : { body: { user_id: 'housr-admin' } }),
      'POST /api/auth/logout': () => { signedOut = true; return { body: { ok: true } }; }
    });
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('ID')).toBeInTheDocument();
    expect(callsTo('POST', '/api/auth/logout')[0].headers.get('X-Requested-With')).toBe('housr-dashboard');
  });
});

describe('App global filters (property search and city)', () => {
  it('narrows every page to the chosen property until cleared', async () => {
    window.sessionStorage.removeItem('housr-property-filter');
    // The property search sits in the header of the tables; Home has its own search box.
    window.location.hash = 'prices';
    const user = setup();
    const main = () => screen.getByRole('main');
    await waitFor(() => expect(main()).toHaveTextContent('Housr Banjara'));
    expect(main()).toHaveTextContent('Housr Koramangala');

    await user.click(screen.getByRole('button', { name: 'Search properties' }));
    await user.type(screen.getByRole('combobox', { name: 'Search properties' }), 'kora');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.keyboard('{Enter}');

    const bar = screen.getByRole('region', { name: 'Property filter' });
    expect(bar).toHaveTextContent('Housr Koramangala · Bengaluru');
    await waitFor(() => expect(main()).not.toHaveTextContent('Housr Banjara'));
    expect(main()).toHaveTextContent('Housr Koramangala');

    // The three tabs from the bar, then pages under More (by link): only Koramangala
    for (const label of ['Competitors', 'Reviews', 'Prices']) {
      await user.click(within(bar).getByRole('button', { name: label }));
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(main()).not.toHaveTextContent('Housr Wakad');
      expect(main()).not.toHaveTextContent('Housr Banjara');
    }
    for (const id of ['pricing', 'logs', 'management'] as PageId[]) {
      window.location.hash = id;
      await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title(id)));
      await waitFor(() => expect(main()).toHaveTextContent('Housr Koramangala'));
      expect(main()).not.toHaveTextContent('Housr Wakad');
    }

    // Clearing brings everything back
    await user.click(within(screen.getByRole('region', { name: 'Property filter' })).getByRole('button', { name: 'Show all properties' }));
    expect(screen.queryByRole('region', { name: 'Property filter' })).not.toBeInTheDocument();
    await waitFor(() => expect(main()).toHaveTextContent('Housr Wakad'));
    window.sessionStorage.removeItem('housr-property-filter');
  });

  it('the city filter narrows the tabs and the pages under More', async () => {
    const user = setup();
    const main = () => screen.getByRole('main');
    await waitFor(() => expect(main()).toHaveTextContent('Housr Banjara'));
    const cities = screen.getByRole('group', { name: 'Choose a city' });
    await user.click(within(cities).getByRole('button', { name: /^Pune/ }));
    await waitFor(() => expect(main()).not.toHaveTextContent('Housr Banjara'));
    expect(main()).toHaveTextContent('Housr Wakad');
    window.location.hash = 'pricing';
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title('pricing')));
    await waitFor(() => expect(main()).toHaveTextContent('Housr Wakad'));
    expect(main()).not.toHaveTextContent('Housr Koramangala');
    await user.click(within(cities).getByRole('button', { name: /^All cities/ }));
    await waitFor(() => expect(main()).toHaveTextContent('Housr Koramangala'));
  });
});

describe('App navigation', () => {
  it('opens every tab and every More page with exactly one h1 and syncs the hash', async () => {
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: HOME_TITLE });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // Home shows the other pages under "More" in the sidebar; the list stays open while moving around.
    await user.click(screen.getByRole('button', { name: 'More', expanded: false }));
    for (const id of [...MAIN_TABS, ...MORE_PAGES]) {
      await user.click(pageLink(id));
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title(id));
      expect(pageLink(id)).toHaveAttribute('aria-current', 'page');
      // Some pages add their own settings after the name ("#pricing?pageSize=25").
      expect(window.location.hash.split('?')[0]).toBe(`#${id}`);
    }
    expect(window.location.hash).toBe('#settings');
    // The Home button is in the sidebar on every page and leads back.
    const home = screen.getByRole('button', { name: 'Home' });
    expect(home).not.toHaveAttribute('aria-current');
    await user.click(home);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE);
    expect(window.location.hash).toBe(`#${HOME_PAGE}`);
    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  });

  it('opens the page named in the hash, falls back to Home, follows hashchange', async () => {
    window.location.hash = 'ratings';
    setup();
    expect(await screen.findByRole('heading', { level: 1, name: title('ratings') })).toBeInTheDocument();
    window.location.hash = 'nope';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE));
  });

  it('goes to the data log from "View all" on Price charts', async () => {
    window.location.hash = 'overview';
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'View all' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title('logs'));
  });

  it('opens the property drawer on Price charts through the hash and closes it', async () => {
    window.location.hash = 'overview';
    const user = setup();
    const leaderboard = await screen.findByRole('region', { name: 'Price-gap leaderboard' });
    await user.click(within(leaderboard).getByRole('button', { name: /Housr Banjara/ }));
    await waitFor(() => expect(window.location.hash).toContain('property=Housr+Banjara'));
    await user.click(screen.getByRole('button', { name: 'Close property details' }));
    await waitFor(() => expect(window.location.hash).toBe('#overview'));
  });

  it('Back returns to the previous page; from the first page it leads Home', async () => {
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: HOME_TITLE });
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More', expanded: false }));
    await user.click(pageLink('comps'));
    await user.click(pageLink('reviews'));
    await user.click(await screen.findByRole('button', { name: 'Back to Competitors' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title('comps')));
    await user.click(await screen.findByRole('button', { name: 'Back to Home' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument());
  });

  it('a page opened from a link has Back to Home', async () => {
    window.location.hash = 'logs';
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Back to Home' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE));
    expect(window.location.hash).toBe(`#${HOME_PAGE}`);
  });

  it('the Home button is on every page and clears the city, like the logo', async () => {
    window.location.hash = 'pricing';
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: title('pricing') });
    await user.click(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: /^Pune/ }));
    await user.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE));
    expect(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: /^All cities/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('the logo goes Home from anywhere and clears the city', async () => {
    window.location.hash = 'logs';
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: title('logs') });
    await user.click(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: /^Pune/ }));
    await user.click(screen.getByRole('button', { name: 'Housr home' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(HOME_TITLE));
    expect(window.location.hash).toBe(`#${HOME_PAGE}`);
    expect(within(screen.getByRole('group', { name: 'Choose a city' })).getByRole('button', { name: /^All cities/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reloads on refresh', async () => {
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload, hash: '#prices' } });
    try {
      const user = setup();
      await user.click(await screen.findByRole('button', { name: 'Load the newest prices' }));
      expect(reload).toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });
});
