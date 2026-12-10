import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { freezeDate, standardApi } from '../test/fixtures';
import { callsTo, mockApi } from '../test/api';

const pageTitles: Array<[string, string]> = [
  ['Overview', 'Dashboard Overview'],
  ['Property Pricing', 'Property Pricing'],
  ['Property Management', 'Property Management'],
  ['Historical Analytics', 'Historical Analytics'],
  ['Pricing Intelligence', 'Pricing Intelligence'],
  ['Ratings & Reviews', 'Ratings & Reviews'],
  ['Collection Logs', 'Collection Logs'],
  ['Settings', 'Settings & Configuration']
];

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
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' })).toBeInTheDocument();
  });

  it('signs in with ID and password in one step and lands on the overview', async () => {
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
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#overview');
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

describe('App property search (global property filter)', () => {
  it('narrows every page to the chosen property until cleared', async () => {
    window.sessionStorage.removeItem('housr-property-filter');
    const user = setup();
    const main = () => screen.getByRole('main');
    const board = await screen.findByRole('region', { name: 'Price-gap leaderboard' });
    await waitFor(() => expect(board).toHaveTextContent('Housr Banjara'));
    expect(board).toHaveTextContent('Housr Koramangala');

    await user.click(screen.getByRole('button', { name: 'Search properties' }));
    await user.type(screen.getByRole('combobox', { name: 'Search properties' }), 'kora');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await user.keyboard('{Enter}');

    const bar = screen.getByRole('region', { name: 'Property filter' });
    expect(bar).toHaveTextContent('Housr Koramangala · Bengaluru');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Price-gap leaderboard' })).not.toHaveTextContent('Housr Banjara'));
    expect(screen.getByRole('region', { name: 'Price-gap leaderboard' })).toHaveTextContent('Housr Koramangala');

    // Every property page from the bar shows only Koramangala
    const pages: Array<[string, boolean]> = [['Property Pricing', true], ['Collection Logs', true], ['Property Management', true], ['Pricing Intelligence', false], ['Historical Analytics', false], ['Ratings & Reviews', false]];
    for (const [label, hasRows] of pages) {
      await user.click(within(bar).getByRole('button', { name: label }));
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(label);
      if (hasRows) await waitFor(() => expect(main()).toHaveTextContent('Housr Koramangala'));
      else await new Promise(resolve => setTimeout(resolve, 50));
      expect(main()).not.toHaveTextContent('Housr Wakad');
      expect(main()).not.toHaveTextContent('Housr Banjara');
    }

    // Clearing brings everything back
    await user.click(within(bar).getByRole('button', { name: 'Show all properties' }));
    expect(screen.queryByRole('region', { name: 'Property filter' })).not.toBeInTheDocument();
    await waitFor(() => expect(main()).toHaveTextContent('Housr Wakad'));
    window.sessionStorage.removeItem('housr-property-filter');
  });
});

describe('App navigation', () => {
  it('navigates every page with exactly one h1 and syncs the hash', async () => {
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' });
    const nav = screen.getByRole('complementary', { name: 'Primary navigation' });
    for (const [label, title] of pageTitles) {
      await user.click(within(nav).getByRole('button', { name: label }));
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
      expect(within(nav).getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page');
    }
    expect(window.location.hash).toBe('#settings');
  });

  it('opens the page named in the hash, falls back to overview, follows hashchange', async () => {
    window.location.hash = 'ratings';
    setup();
    expect(await screen.findByRole('heading', { level: 1, name: 'Ratings & Reviews' })).toBeInTheDocument();
    window.location.hash = 'nope';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard Overview'));
  });

  it('goes to collection logs from "View all"', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'View all' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Collection Logs');
  });

  it('opens the property drawer through the hash and closes it', async () => {
    const user = setup();
    const leaderboard = await screen.findByRole('region', { name: 'Price-gap leaderboard' });
    await user.click(within(leaderboard).getByRole('button', { name: /Housr Banjara/ }));
    await waitFor(() => expect(window.location.hash).toContain('property=Housr+Banjara'));
    await user.click(screen.getByRole('button', { name: 'Close property details' }));
    await waitFor(() => expect(window.location.hash).toBe('#overview'));
  });

  it('Back returns to the previous page; a page opened directly goes back to the overview', async () => {
    const user = setup();
    await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' });
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    const nav = screen.getByRole('complementary', { name: 'Primary navigation' });
    await user.click(within(nav).getByRole('button', { name: 'Comp Sets' }));
    await user.click(within(nav).getByRole('button', { name: 'Ratings & Reviews' }));
    await user.click(await screen.findByRole('button', { name: 'Back to Comp Sets' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Comp Sets'));
    await user.click(await screen.findByRole('button', { name: 'Back to Overview' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard Overview'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument());
  });

  it('a page opened from a link has Back to the overview', async () => {
    window.location.hash = 'logs';
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Back to Overview' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dashboard Overview'));
    expect(window.location.hash).toBe('#overview');
  });

  it('reloads on refresh', async () => {
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, reload, hash: '#overview' } });
    try {
      const user = setup();
      await user.click(await screen.findByRole('button', { name: 'Refresh dashboard' }));
      expect(reload).toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });
});
