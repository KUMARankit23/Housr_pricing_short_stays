import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignIn } from '../auth/SignIn';
import { calls, callsTo, mockApi } from '../../test/api';

function setup() {
  const onSuccess = vi.fn();
  const user = userEvent.setup();
  render(<SignIn onSuccess={onSuccess} />);
  return { onSuccess, user };
}

async function submit(user: ReturnType<typeof userEvent.setup>, id = 'housr-admin', password = 'correct horse') {
  if (id) await user.type(screen.getByLabelText('ID'), id);
  if (password) await user.type(screen.getByLabelText('Password'), password);
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('SignIn', () => {
  it('has one screen: labelled ID and password, focus on ID, logo as the h1, no authenticator step', () => {
    setup();
    const id = screen.getByLabelText('ID');
    expect(id).toHaveFocus();
    expect(id).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
    expect(screen.getByRole('heading', { level: 1 })).toContainElement(screen.getByAltText('Housr'));
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveStyle({ minHeight: '44px' });
    expect(document.body.textContent).not.toMatch(/authenticator|6-digit|code/i);
  });

  it('signs in with ID and password in one request (ID trimmed, password as typed)', async () => {
    mockApi({ 'POST /api/auth/login': { ok: true, message: 'Signed in' } });
    const { onSuccess, user } = setup();
    await submit(user, '  housr-admin ', ' pass word ');
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(callsTo('POST', '/api/auth/login')[0].body).toEqual({ user_id: 'housr-admin', password: ' pass word ' });
    expect(calls).toHaveLength(1);
  });

  it('show / hide password toggles the field type', async () => {
    const { user } = setup();
    await user.type(screen.getByLabelText('Password'), 'secret');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });

  it('empty fields: asks for both, sends nothing', async () => {
    const { onSuccess, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter your ID and password.');
    await user.type(screen.getByLabelText('ID'), '   ');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your ID and password.');
    expect(calls).toHaveLength(0);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('wrong ID or password: shows the server message, clears the password, keeps the ID, stays enabled', async () => {
    mockApi({ 'POST /api/auth/login': { status: 401, body: { error: 'ID or password is incorrect.' } } });
    const { onSuccess, user } = setup();
    await submit(user, 'someone', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent('ID or password is incorrect.');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('ID')).toHaveValue('someone');
    expect(screen.getByLabelText('ID')).toBeEnabled();
    expect(screen.getByLabelText('ID')).toHaveAttribute('aria-invalid', 'true');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('a second attempt after an error clears the old message and can succeed', async () => {
    let attempt = 0;
    mockApi({ 'POST /api/auth/login': () => (++attempt === 1 ? { status: 401, body: { error: 'ID or password is incorrect.' } } : { body: { ok: true } }) });
    const { onSuccess, user } = setup();
    await submit(user, 'housr-admin', 'wrong');
    await screen.findByRole('alert');
    await user.type(screen.getByLabelText('Password'), 'right');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  const failures: Array<[string, () => Response | Promise<Response>, string]> = [
    ['offline / DNS failure', () => { throw new TypeError('Failed to fetch'); }, "Can't reach the server. Check your internet connection and try again."],
    ['too many attempts (429)', () => new Response(JSON.stringify({ error: 'Too many attempts. Please wait 15 minutes and try again.' }), { status: 429 }), 'Too many attempts. Please wait 15 minutes and try again.'],
    ['429 without a JSON body', () => new Response('slow down', { status: 429 }), 'Too many attempts. Please wait 15 minutes and try again.'],
    ['server not configured (503)', () => new Response(JSON.stringify({ error: 'Service is not configured yet.' }), { status: 503 }), 'The server is not set up yet. Ask the admin to check the backend settings.'],
    ['gateway error with an HTML body (502)', () => new Response('<html>Bad gateway</html>', { status: 502 }), 'The server had a problem. Please try again in a minute.'],
    ['500 with an empty body', () => new Response(null, { status: 500 }), 'The server had a problem. Please try again in a minute.'],
    ['400 with no message', () => new Response('{}', { status: 400 }), 'Sign-in failed. Please try again.']
  ];
  for (const [name, respond, message] of failures) {
    it(`${name}: shows a clear message and lets you try again`, async () => {
      mockApi({ 'POST /api/auth/login': respond });
      const { onSuccess, user } = setup();
      await submit(user);
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
      expect(onSuccess).not.toHaveBeenCalled();
    });
  }

  it('shows a busy state while waiting and ignores double submits', async () => {
    let release: (value: Response) => void = () => undefined;
    mockApi({ 'POST /api/auth/login': () => new Promise<Response>(resolve => { release = resolve; }) });
    const { onSuccess, user } = setup();
    await submit(user);
    const busy = await screen.findByRole('button', { name: /Signing in/ });
    expect(busy).toBeDisabled();
    expect(screen.getByLabelText('ID')).toBeDisabled();
    await user.click(busy);
    expect(callsTo('POST', '/api/auth/login')).toHaveLength(1);
    release(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('never renders secrets or extra fields the server might send', async () => {
    mockApi({ 'POST /api/auth/login': { status: 401, body: { error: 'ID or password is incorrect.', debug: 'hash=scrypt$...', token: 'abc' } } });
    const { user } = setup();
    await submit(user);
    await screen.findByRole('alert');
    expect(document.body.textContent).not.toMatch(/scrypt|token|debug/i);
  });
});
