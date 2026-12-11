import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { resetApi, apiFetchDelegate } from './api';
import { clearPricingCache } from '../services/sheetsApi';
import { clearSharedGets } from '../services/api';

// Most tests use made-up property names. The 15-property limit (lib/portfolio) is switched off
// here and tested on its own in lib/__tests__/portfolio.test.ts (which uses the real module).
vi.mock('../lib/portfolio', async importOriginal => {
  const real = await importOriginal<typeof import('../lib/portfolio')>();
  return { ...real, isTrackedProperty: () => true, onlyTracked: <T,>(rows: T[]) => rows };
});

// One stable fetch for the whole run. useAuth wraps window.fetch when it is first
// imported, so tests swap the handler (see ./api.ts) instead of replacing fetch.
window.fetch = apiFetchDelegate as typeof fetch;
// In a browser `window === globalThis`; in jsdom they differ, so make the global `fetch`
// identifier follow window.fetch (where useAuth installs its 401 interceptor).
if ((window as unknown) !== globalThis) {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    get: () => window.fetch,
    set: (value: typeof fetch) => { window.fetch = value; }
  });
}

// jsdom gaps
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  }) as MediaQueryList;
}

class ResizeObserverStub {
  observe() { /* charts render at 0x0 in jsdom */ }
  unobserve() { /* noop */ }
  disconnect() { /* noop */ }
}
if (!('ResizeObserver' in window)) {
  (window as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
  (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
}
window.scrollTo = (() => undefined) as typeof window.scrollTo;
if (!Element.prototype.scrollBy) Element.prototype.scrollBy = (() => undefined) as typeof Element.prototype.scrollBy;
if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:stub';
if (!URL.revokeObjectURL) URL.revokeObjectURL = () => undefined;

// Recharts warns about 0x0 containers in jsdom; that noise is expected.
const originalWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].includes('of chart should be greater than 0')) return;
  originalWarn(...args);
};

afterEach(() => {
  cleanup();
  resetApi();
  clearPricingCache();
  clearSharedGets();
  vi.useRealTimers();
  try {
    window.sessionStorage.clear();
    window.localStorage.clear();
  } catch {
    // storage unavailable
  }
  window.location.hash = '';
});
