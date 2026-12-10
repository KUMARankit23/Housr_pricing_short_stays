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
    expect(await screen.findByLabelText('Phone Number')).toBeInTheDocument();
  });

  it('shows a retryable error when the session check fails', async () => {
    const user = setup({ 'GET /api/auth/me': { status: 503, body: { error: 'Service is not configured yet.' } } });
    expect(await screen.findByText('Unable to load')).toBeInTheDocument();
    expect(screen.getByText('Service is not configured yet.')).toBeInTheDocument();
    mockApi(standardApi());
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' })).toBeInTheDocument();
  });

  it('signs in through both steps and lands on the overview', async () => {
    let authed = false;
    const user = setup({
      ...standardApi(),
      'GET /api/auth/me': () => (authed ? { body: { phone: '+919999900000' } } : { status: 401, body: {} }),
      'POST /api/auth/login': { ok: true, challenge_id: 'c', message: '' },
      'POST /api/auth/verify': () => { authed = true; return { body: { ok: true } }; }
    });
    await user.type(await screen.findByLabelText('Phone Number'), '9999900000');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    await user.type(await screen.findByLabelText('Authenticator Code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard Overview' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#overview');
  });

  it('returns to sign-in when a data call gets 401 (expired session)', async () => {
    let expired = false;
    setup({
      ...standardApi(),
      'GET /api/auth/me': () => (expired ? { status: 401, body: {} } : { body: { phone: '+91' } }),
      'GET /api/pricing': () => { expired = true; return { status: 401, body: { error: 'Unauthorized' } }; }
    });
    expect(await screen.findByLabelText('Phone Number')).toBeInTheDocument();
  });

  it('signs out', async () => {
    let signedOut = false;
    const user = setup({
      ...standardApi(),
      'GET /api/auth/me': () => (signedOut ? { status: 401, body: {} } : { body: { phone: '+91' } }),
      'POST /api/auth/logout': () => { signedOut = true; return { body: { ok: true } }; }
    });
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByLabelText('Phone Number')).toBeInTheDocument();
    expect(callsTo('POST', '/api/auth/logout')[0].headers.get('X-Requested-With')).toBe('housr-dashboard');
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
