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

/**
 * `fresh: true` (Retry / Reload buttons, reads right before a write) skips the shared answer.
 * `persist: true` also saves a successful answer in this browser, so the next visit can show it at
 * once (see readPersisted) while the fresh copy loads.
 */
export function apiGetShared(path: string, { fresh = false, persist = false }: { fresh?: boolean; persist?: boolean } = {}): Promise<Response> {
  const hit = fresh ? undefined : sharedGets.get(path);
  if (hit && Date.now() - hit.at < SHARED_GET_MS) return hit.promise.then(response => response.clone());
  const promise = apiFetch(path);
  const entry = { at: Date.now(), promise };
  sharedGets.set(path, entry);
  const forget = () => { if (sharedGets.get(path) === entry) sharedGets.delete(path); };
  promise.then(response => {
    if (!response.ok) { forget(); return; }
    if (persist) response.clone().text().then(text => writePersisted(path, text), () => undefined);
  }, forget);
  return promise.then(response => response.clone());
}

// ---------------------------------------------------------------------------
// Last good data, kept in this browser (localStorage) so a page opens instantly with what was
// shown last time, then refreshes. Only list reads that pass `persist: true` are kept, for at most
// PERSIST_MAX_AGE_MS. Everything is removed on sign-out and when the session ends (401).
// ---------------------------------------------------------------------------
const PERSIST_PREFIX = 'housr-data:v1:';
export const PERSIST_MAX_AGE_MS = 24 * 60 * 60_000;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Same list, other parameters (e.g. yesterday's fromDate): replaced, not kept alongside. */
const basePath = (path: string) => path.split('?')[0];

function writePersisted(path: string, text: string): void {
  const store = storage();
  if (!store) return;
  try {
    for (let i = store.length - 1; i >= 0; i -= 1) {
      const key = store.key(i);
      if (key?.startsWith(PERSIST_PREFIX) && key !== PERSIST_PREFIX + path && basePath(key.slice(PERSIST_PREFIX.length)) === basePath(path)) {
        store.removeItem(key);
      }
    }
    store.setItem(PERSIST_PREFIX + path, JSON.stringify({ at: Date.now(), body: text }));
  } catch {
    // Quota or privacy mode: the page simply loads from the network as before.
    try { store.removeItem(PERSIST_PREFIX + path); } catch { /* ignore */ }
  }
}

/**
 * The last good answer for `path` saved in this browser (parsed JSON), or null if none or too old.
 * Falls back to the same list saved with other parameters (e.g. yesterday's fromDate).
 */
export function readPersisted(path: string): { json: unknown; at: number } | null {
  const store = storage();
  if (!store) return null;
  try {
    let raw = store.getItem(PERSIST_PREFIX + path);
    for (let i = 0; !raw && i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(PERSIST_PREFIX) && basePath(key.slice(PERSIST_PREFIX.length)) === basePath(path)) raw = store.getItem(key);
    }
    if (!raw) return null;
    const saved = JSON.parse(raw) as { at?: unknown; body?: unknown };
    if (typeof saved.at !== 'number' || typeof saved.body !== 'string') return null;
    if (Date.now() - saved.at > PERSIST_MAX_AGE_MS || saved.at > Date.now() + 60_000) return null;
    return { json: JSON.parse(saved.body), at: saved.at };
  } catch {
    return null;
  }
}

/** Forget every saved answer (sign-out, session ended). */
export function clearPersisted(): void {
  const store = storage();
  if (!store) return;
  try {
    for (let i = store.length - 1; i >= 0; i -= 1) {
      const key = store.key(i);
      if (key?.startsWith(PERSIST_PREFIX)) store.removeItem(key);
    }
  } catch {
    // storage unavailable
  }
}

/** Forget shared GETs (after a write, so the next read is fresh; and between tests). */
export function clearSharedGets(): void {
  sharedGets.clear();
}
