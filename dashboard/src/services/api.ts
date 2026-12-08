/**
 * All API calls go to the same origin under /api.
 * - Production: dashboard/vercel.json rewrites /api/* to the backend project,
 *   so the session cookie is first-party and never blocked by the browser.
 * - Development: the Vite dev server proxies /api to http://localhost:3001.
 */

const API_BASE = '/api';

export function apiUrl(path: string): string {
  return `${API_BASE}/${path.replace(/^\/+/, '')}`;
}

/** fetch() for the API: same-origin cookies plus the header the backend requires on writes. */
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'housr-dashboard');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(apiUrl(path), { ...init, headers, credentials: 'same-origin' });
}
