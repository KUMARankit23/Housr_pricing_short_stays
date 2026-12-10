/**
 * Auth Service - sign in with an ID and password.
 *
 * - No localStorage/sessionStorage: the session is an HttpOnly cookie set by the API.
 * - Every failure becomes an Error with a message that can be shown to the user as is.
 */

import { apiFetch, clearPersisted } from './api';

export interface AuthUser {
  user_id: string;
  created_at?: number;
}

export interface LoginResponse {
  ok: boolean;
  message: string;
}

export const NETWORK_ERROR = "Can't reach the server. Check your internet connection and try again.";

/** A user-facing message for a failed response: the API's own message, else one by status. */
export async function errorMessage(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: unknown; message?: unknown } | null;
  const fromApi = [body?.error, body?.message].find(v => typeof v === 'string' && v.trim());
  if (typeof fromApi === 'string' && response.status !== 503) return fromApi;
  if (response.status === 429) return 'Too many attempts. Please wait 15 minutes and try again.';
  if (response.status === 503) return 'The server is not set up yet. Ask the admin to check the backend settings.';
  if (response.status >= 500) return 'The server had a problem. Please try again in a minute.';
  return fallback;
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await apiFetch(path, init);
  } catch {
    throw new Error(NETWORK_ERROR);
  }
}

class AuthServiceImpl {
  async login(userId: string, password: string): Promise<LoginResponse> {
    const response = await send('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId, password })
    });
    if (!response.ok) throw new Error(await errorMessage(response, 'Sign-in failed. Please try again.'));
    return response.json().catch(() => ({ ok: true, message: 'Signed in' }));
  }

  async getMe(): Promise<AuthUser> {
    const response = await send('/auth/me', { method: 'GET' });
    if (response.status === 401) throw new Error('UNAUTHORIZED');
    if (!response.ok) throw new Error(await errorMessage(response, 'Failed to get user'));
    return response.json();
  }

  async logout(): Promise<void> {
    // Saved page data belongs to this session: remove it before anything else.
    clearPersisted();
    try {
      const response = await apiFetch('/auth/logout', { method: 'POST' });
      if (!response.ok) console.error('Logout failed:', response.status);
    } catch {
      console.error('Logout failed: network error');
    }
  }
}

export const authService = new AuthServiceImpl();
