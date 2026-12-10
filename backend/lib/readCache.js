/**
 * Per-instance read cache for Apps Script reads, built so a slow or failing Apps Script
 * does not take the dashboard down with it.
 *
 * - Fresh for `ttlMs` (default 60 s): served straight from memory.
 * - After that the entry is stale but kept for `staleMs` (default 30 min). A stale hit starts a
 *   refresh and waits up to `staleWaitMs` (default 2.5 s) for it; if Apps Script is slower than
 *   that, or fails, the stale value is served and the refresh carries on for the next request
 *   (stale-while-revalidate + stale-if-error).
 * - With nothing cached, the caller waits for Apps Script and sees its error (nothing to fall back on).
 * - Concurrent misses for the same key share one upstream call (request coalescing).
 * - Errors are never cached.
 * - `invalidate()` (after any write) marks every entry as must-revalidate: the next read waits
 *   for fresh data, and only falls back to the old value if Apps Script then fails. Loads already
 *   in flight are discarded, so data fetched before a write is never stored after it.
 * - Bounded to `maxEntries`; the oldest entry is evicted first.
 *
 * Serverless instances do not share this memory, so a write on one instance does not clear another
 * instance's cache; the 60 s freshness bounds that staleness.
 */

export function cacheKey(action, params = {}) {
  const pairs = Object.keys(params ?? {})
    .filter(key => params[key] !== undefined)
    .sort()
    .map(key => [key, params[key]]);
  return JSON.stringify([action, pairs]);
}

export function createReadCache({
  ttlMs = 60_000,
  staleMs = 30 * 60_000,
  staleWaitMs = 2_500,
  maxEntries = 500,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id)
} = {}) {
  const entries = new Map();
  const inflight = new Map();
  const stats = { hits: 0, misses: 0, coalesced: 0, invalidations: 0, staleServed: 0, staleOnError: 0, refreshed: 0 };
  let generation = 0;

  function load(key, loader) {
    const pending = inflight.get(key);
    if (pending) {
      stats.coalesced += 1;
      return pending;
    }
    const startedIn = generation;
    const promise = Promise.resolve()
      .then(loader)
      .then(value => {
        if (generation === startedIn) {
          entries.delete(key); // re-insert so eviction order follows freshness
          entries.set(key, { value, freshUntil: now() + ttlMs, staleUntil: now() + ttlMs + staleMs, mustRevalidate: false });
          while (entries.size > maxEntries) entries.delete(entries.keys().next().value);
        }
        return value;
      })
      .finally(() => {
        if (inflight.get(key) === promise) inflight.delete(key);
      });
    inflight.set(key, promise);
    // A background refresh nobody awaits must never become an unhandled rejection.
    promise.catch(() => undefined);
    return promise;
  }

  /**
   * Read through the cache. `onStatus` (optional) is told how the value was served:
   * 'hit' (fresh), 'miss' (loaded now), 'refreshed' (stale entry, refreshed in time),
   * 'stale' (served old data while Apps Script was slow) or 'stale-error' (Apps Script failed).
   */
  function get(action, params, loader, onStatus = () => undefined) {
    if (!(ttlMs > 0)) return Promise.resolve().then(loader);
    const key = cacheKey(action, params);
    const t = now();

    let hit = entries.get(key);
    if (hit && t >= hit.staleUntil) {
      entries.delete(key);
      hit = undefined;
    }
    if (hit && !hit.mustRevalidate && t < hit.freshUntil) {
      stats.hits += 1;
      onStatus('hit');
      return Promise.resolve(hit.value);
    }

    if (!hit) {
      if (inflight.has(key)) {
        stats.coalesced += 1;
        onStatus('miss');
        return inflight.get(key);
      }
      stats.misses += 1;
      onStatus('miss');
      return load(key, loader);
    }

    // Stale (or invalidated) entry: refresh, but fall back on it.
    const fallback = hit.value;
    const refresh = load(key, loader);
    if (hit.mustRevalidate) {
      return refresh.then(
        value => { stats.refreshed += 1; onStatus('refreshed'); return value; },
        () => { stats.staleOnError += 1; onStatus('stale-error'); return fallback; }
      );
    }
    return new Promise(resolve => {
      let settled = false;
      const timer = setTimer(() => {
        if (settled) return;
        settled = true;
        stats.staleServed += 1;
        onStatus('stale');
        resolve(fallback);
      }, staleWaitMs);
      refresh.then(
        value => {
          if (settled) return;
          settled = true;
          clearTimer(timer);
          stats.refreshed += 1;
          onStatus('refreshed');
          resolve(value);
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimer(timer);
          stats.staleOnError += 1;
          onStatus('stale-error');
          resolve(fallback);
        }
      );
    });
  }

  function invalidate() {
    generation += 1;
    stats.invalidations += 1;
    for (const entry of entries.values()) entry.mustRevalidate = true;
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
