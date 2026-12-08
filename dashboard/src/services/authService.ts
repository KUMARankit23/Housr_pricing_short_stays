/**
 * Auth Service - Backend authentication integration
 * 
 * Features:
 * - Self-contained: no localStorage/sessionStorage used
 * - Session management: cookies handled by browser
 * - 401 handler: global redirect to sign-in on unauthorized
 */

import { apiFetch } from './api';

export interface AuthUser {
  phone: string;
  created_at?: number;
  role?: string;
}

export interface LoginResponse {
  ok: boolean;
  challenge_id: string;
  message: string;
}

export interface VerifyResponse {
  ok: boolean;
  message: string;
}

export interface MeResponse {
  phone: string;
  created_at?: number;
  role?: string;
}

class AuthServiceImpl {
  async login(phone: string, password: string): Promise<LoginResponse> {
    const response = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone, password })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || error.message || 'Login failed');
    }

    return response.json();
  }

  async verify(challenge_id: string, code: string): Promise<VerifyResponse> {
    const response = await apiFetch('/auth/verify', {
      method: 'POST',
      body: JSON.stringify({ challenge_id, code })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || error.message || 'Verification failed');
    }

    return response.json();
  }

  async getMe(): Promise<AuthUser> {
    const response = await apiFetch('/auth/me', {
      method: 'GET'
    });

    if (response.status === 401) {
      throw new Error('UNAUTHORIZED');
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || error.message || 'Failed to get user');
    }

    return response.json();
  }

  async logout(): Promise<void> {
    const response = await apiFetch('/auth/logout', {
      method: 'POST'
    });

    if (!response.ok) {
      console.error('Logout failed:', response.status);
    }
  }
}

export const authService = new AuthServiceImpl();
