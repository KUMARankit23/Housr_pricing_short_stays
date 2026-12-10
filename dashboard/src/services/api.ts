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
  const request = fetch(apiUrl(path), { ...init, headers, credentials: 'same-origin' });
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    // A write changes what the lists contain: the next read must not reuse a shared answer.
    clearSharedGets();
    request.finally(clearSharedGets).catch(() => undefined);
  }
  return request;
}

// ---------------------------------------------------------------------------
// Shared GET requests: the header search, the page and its cards often ask for the same list at the
// same moment. One request serves them all for a few seconds, so a page load is one call per list,
// not one per component. Failed answers are dropped at once so the next caller retries.
// ---------------------------------------------------------------------------
export const SHARED_GET_MS = 15_000;
const sharedGets = new Map<string, { at: number; promise: Promise<Response> }>();

/** `fresh: true` (Retry / Reload buttons, reads right before a write) skips the shared answer. */
export function apiGetShared(path: string, { fresh = false }: { fresh?: boolean } = {}): Promise<Response> {
  const hit = fresh ? undefined : sharedGets.get(path);
  if (hit && Date.now() - hit.at < SHARED_GET_MS) return hit.promise.then(response => response.clone());
  const promise = apiFetch(path);
  const entry = { at: Date.now(), promise };
  sharedGets.set(path, entry);
  const forget = () => { if (sharedGets.get(path) === entry) sharedGets.delete(path); };
  promise.then(response => { if (!response.ok) forget(); }, forget);
  return promise.then(response => response.clone());
}

/** Forget shared GETs (after a write, so the next read is fresh; and between tests). */
export function clearSharedGets(): void {
  sharedGets.clear();
}
