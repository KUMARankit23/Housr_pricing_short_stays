import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignIn } from '../auth/SignIn';
import { callsTo, mockApi } from '../../test/api';

function setup() {
  const onSuccess = vi.fn();
  const user = userEvent.setup();
  render(<SignIn onSuccess={onSuccess} />);
  return { onSuccess, user };
}

describe('SignIn', () => {
  it('has labelled inputs, focuses the phone field and shows the logo as the h1', () => {
    setup();
    const phone = screen.getByLabelText('Phone Number');
    expect(phone).toHaveAttribute('type', 'tel');
    expect(phone).toHaveFocus();
    expect(phone).toBeRequired();
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('heading', { level: 1 })).toContainElement(screen.getByAltText('Housr'));
    expect(screen.getByRole('button', { name: 'Sign In' })).toHaveStyle({ minHeight: '44px' });
  });

  it('moves from credentials to the authenticator code screen and signs in', async () => {
    mockApi({
      'POST /api/auth/login': { ok: true, challenge_id: 'chal-1', message: 'code' },
      'POST /api/auth/verify': { ok: true, message: 'Signed in' }
    });
    const { onSuccess, user } = setup();
    await user.type(screen.getByLabelText('Phone Number'), '+91 99999 00000');
    await user.type(screen.getByLabelText('Password'), 'correct horse');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));

    const code = await screen.findByLabelText('Authenticator Code');
    expect(code).toHaveFocus();
    expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    expect(code).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText(/authenticator app/i)).toBeInTheDocument();
    expect(callsTo('POST', '/api/auth/login')[0].body).toEqual({ phone: '+91 99999 00000', password: 'correct horse' });

    await user.type(code, '12a34-56789');
    expect(code).toHaveValue('123456'); // digits only, max 6
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(callsTo('POST', '/api/auth/verify')[0].body).toEqual({ challenge_id: 'chal-1', code: '123456' });
  });

  it('shows the server error for wrong credentials in an alert and stays on step 1', async () => {
    mockApi({ 'POST /api/auth/login': { status: 401, body: { error: 'Phone number or password is incorrect.' } } });
    const { user } = setup();
    await user.type(screen.getByLabelText('Phone Number'), '9999900000');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Phone number or password is incorrect.');
    expect(screen.queryByLabelText('Authenticator Code')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Phone Number')).toBeEnabled();
  });

  it('shows a wrong-code error, clears the code and allows going back', async () => {
    mockApi({
      'POST /api/auth/login': { ok: true, challenge_id: 'c', message: '' },
      'POST /api/auth/verify': { status: 401, body: { error: 'That code is not valid. Check your authenticator app.' } }
    });
    const { onSuccess, user } = setup();
    await user.type(screen.getByLabelText('Phone Number'), '9999900000');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    await user.type(await screen.findByLabelText('Authenticator Code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That code is not valid. Check your authenticator app.');
    expect(screen.getByLabelText('Authenticator Code')).toHaveValue('');
    expect(onSuccess).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Back to Phone & Password/ }));
    expect(screen.getByLabelText('Phone Number')).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('falls back to a generic message on a network failure and shows a busy overlay meanwhile', async () => {
    let release: (value: Response) => void = () => undefined;
    mockApi({ 'POST /api/auth/login': () => new Promise<Response>(resolve => { release = resolve; }) });
    const { user } = setup();
    await user.type(screen.getByLabelText('Phone Number'), '1');
    await user.type(screen.getByLabelText('Password'), '1');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    expect(await screen.findByText('Signing in...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeDisabled();
    release(new Response('gateway down', { status: 502 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Login failed');
  });

  it('never renders a debug OTP or the code from the server', async () => {
    mockApi({ 'POST /api/auth/login': { ok: true, challenge_id: 'c', message: 'Enter code', debug_otp: '424242', code: '424242' } });
    const { user } = setup();
    await user.type(screen.getByLabelText('Phone Number'), '9999900000');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign In' }));
    await screen.findByLabelText('Authenticator Code');
    expect(document.body.textContent).not.toMatch(/424242|debug|OTP:/i);
    expect(screen.getByLabelText('Authenticator Code')).toHaveValue('');
  });
});
