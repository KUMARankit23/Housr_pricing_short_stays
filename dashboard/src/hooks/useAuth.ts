/**
 * useAuth hook - Authentication state management
 * 
 * States:
 * - loading: Initial app load, checking session
 * - authed: User logged in with valid session
 * - anon: No session or session expired
 * - error: Auth service error (network, etc)
 * 
 * Rules:
 * - No localStorage/sessionStorage
 * - Session via secure HttpOnly cookies
 * - 401 errors trigger redirect to sign-in
 */

import { useEffect, useRef, useState, useCallback } from 'react';
import { authService, type AuthUser } from '../services/authService';
import { clearPersisted } from '../services/api';

export type AuthState = 'loading' | 'authed' | 'anon' | 'error';

export interface UseAuthReturn {
  state: AuthState;
  user: AuthUser | null;
  error: Error | null;
  checkSession: () => Promise<void>;
}

// Global 401 handler - navigate to sign-in
let on401Callback: (() => void) | null = null;

export function setOn401Handler(callback: () => void) {
  on401Callback = callback;
}

function triggerOn401() {
  if (on401Callback) {
    on401Callback();
  }
}

// Intercept 401 responses in sheetsApi
const originalFetch = window.fetch;
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const response = await originalFetch(input, init);
  
  if (response.status === 401 && typeof input === 'string' && input.includes('/api/')) {
    clearPersisted(); // the session ended: its saved page data goes with it
    triggerOn401();
  }
  
  return response;
};

export function useAuth(): UseAuthReturn {
  const [state, setState] = useState<AuthState>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const checkInFlight = useRef(false);

  const checkSession = useCallback(async () => {
    if (checkInFlight.current) return;
    checkInFlight.current = true;

    try {
      const authUser = await authService.getMe();
      setUser(authUser);
      setState('authed');
      setError(null);
    } catch (err) {
      const authError = err instanceof Error ? err : new Error('Unknown error');
      
      // 401 means no valid session - go to anon state
      if (authError.message === 'UNAUTHORIZED') {
        clearPersisted();
        setUser(null);
        setState('anon');
        setError(null);
      } else {
        // Other errors (network, etc) are errors
        setUser(null);
        setState('error');
        setError(authError);
      }
    } finally {
      checkInFlight.current = false;
    }
  }, []);

  // Check session on mount
  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  return { state, user, error, checkSession };
}
