/**
 * Small per-instance read cache for Apps Script reads.
 *
 * - Entries live for `ttlMs` (default 60 s) and are keyed by action + params.
 * - Concurrent misses for the same key share one upstream call (request coalescing).
 * - Errors are never cached: a failed load is dropped so the next request retries.
 * - `invalidate()` drops everything, including loads already in flight, so data
 *   fetched before a write can never be stored after it.
 * - Bounded to `maxEntries`; the oldest entry is evicted first.
 *
 * Serverless instances do not share this memory, so a write on one instance does
 * not clear another instance's cache; the short TTL bounds that staleness.
 */

export function cacheKey(action, params = {}) {
  const pairs = Object.keys(params ?? {})
    .filter(key => params[key] !== undefined)
    .sort()
    .map(key => [key, params[key]]);
  return JSON.stringify([action, pairs]);
}

export function createReadCache({ ttlMs = 60_000, maxEntries = 500, now = () => Date.now() } = {}) {
  const entries = new Map();
  const inflight = new Map();
  const stats = { hits: 0, misses: 0, coalesced: 0, invalidations: 0 };
  let generation = 0;

  function get(action, params, loader) {
    if (!(ttlMs > 0)) return Promise.resolve().then(loader);
    const key = cacheKey(action, params);

    const hit = entries.get(key);
    if (hit) {
      if (hit.expiresAt > now()) {
        stats.hits += 1;
        return Promise.resolve(hit.value);
      }
      entries.delete(key);
    }

    const pending = inflight.get(key);
    if (pending) {
      stats.coalesced += 1;
      return pending;
    }

    stats.misses += 1;
    const startedIn = generation;
    const promise = Promise.resolve()
      .then(loader)
      .then(value => {
        if (generation === startedIn) {
          entries.set(key, { value, expiresAt: now() + ttlMs });
          while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
        }
        return value;
      })
      .finally(() => {
        if (inflight.get(key) === promise) inflight.delete(key);
      });
    inflight.set(key, promise);
    return promise;
  }

  function invalidate() {
    generation += 1;
    stats.invalidations += 1;
    entries.clear();
    inflight.clear();
  }

  return {
    get,
    invalidate,
    stats,
    get size() {
      return entries.size;
    }
  };
}
