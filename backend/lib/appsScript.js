/**
 * Google Apps Script client.
 *
 * Reads use GET (Apps Script doGet only sees query parameters).
 * Writes use a JSON POST body (doPost reads e.postData), so the token is not
 * put in the URL for writes.
 */

/** Timeout for writes and for a read's retry. */
export const REQUEST_TIMEOUT_MS = 12_000;
/**
 * A read normally answers in 2–4 s, but Apps Script sometimes stalls on one execution when several
 * requests arrive together. Give the first attempt 8 s, then retry on a fresh execution (12 s).
 */
export const FIRST_READ_TIMEOUT_MS = 8_000;
/** Extra attempts for a read after a timeout, a network error or a 5xx/429 from Apps Script. */
export const READ_RETRIES = 1;

export class AppsScriptError extends Error {
  constructor(message, { status = 502, userMessage, retryable = false } = {}) {
    super(message);
    this.name = 'AppsScriptError';
    this.status = status;
    this.userMessage = userMessage;
    /** True for failures worth one more try (network, 5xx, 429), false for answers that would repeat. */
    this.retryable = retryable;
  }
}

function isTimeout(err) {
  return err?.name === 'TimeoutError' || err?.name === 'AbortError';
}

/**
 * Network failures (connection refused, DNS, reset) become a 502 AppsScriptError.
 * Only a short error code is kept: transport error messages can contain the
 * request URL, and read URLs carry the token in the query string.
 */
function transportError(err) {
  if (isTimeout(err)) return err;
  const code = err?.cause?.code || err?.code || err?.name || 'error';
  return new AppsScriptError(`Apps Script request failed (${String(code).slice(0, 40)})`, { retryable: true });
}

async function parseJson(response) {
  let text;
  try {
    text = await response.text();
  } catch (err) {
    throw transportError(err);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppsScriptError(`Apps Script returned non-JSON (status ${response.status})`);
  }
}

export function createAppsScriptClient({ url, token, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS, readRetries = READ_RETRIES }) {
  async function send(target, init = {}, limitMs = timeoutMs) {
    try {
      return await fetchImpl(target, { ...init, signal: AbortSignal.timeout(limitMs) });
    } catch (err) {
      throw transportError(err);
    }
  }

  /** Reads are idempotent: retry once after a timeout or a transient failure (Apps Script cold starts). */
  async function read(action, parameters = {}) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await readOnce(action, parameters, attempt === 0 ? Math.min(FIRST_READ_TIMEOUT_MS, timeoutMs) : timeoutMs);
      } catch (err) {
        const retryable = isTimeout(err) || err?.retryable === true;
        if (!retryable || attempt >= readRetries) throw err;
        console.warn(`[apps-script] ${action} read failed (${isTimeout(err) ? 'timeout' : err.message}); retrying`);
      }
    }
  }

  async function readOnce(action, parameters, limitMs) {
    const target = new URL(url);
    target.searchParams.set('action', action);
    target.searchParams.set('token', token);
    for (const [key, value] of Object.entries(parameters)) {
      if (value !== undefined && value !== null && value !== '') {
        target.searchParams.set(key, String(value));
      }
    }

    const response = await send(target, {}, limitMs);
    if (!response.ok) {
      throw new AppsScriptError(`Apps Script read failed with status ${response.status}`, {
        retryable: response.status >= 500 || response.status === 429
      });
    }
    const result = await parseJson(response);
    // Some actions (e.g. reviews) return a bare JSON array instead of {ok, data}.
    if (Array.isArray(result)) return result;
    if (!result || result.ok !== true) {
      throw new AppsScriptError('Apps Script returned an unsuccessful read response');
    }
    return result.data;
  }

  async function write(action, body) {
    const response = await send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, action, token })
    });
    if (!response.ok) {
      throw new AppsScriptError(`Apps Script write failed with status ${response.status}`);
    }
    const result = await parseJson(response);
    if (!result || result.ok !== true) {
      const reason = typeof result?.error === 'string' ? result.error : 'Request was rejected';
      // Token problems are a server misconfiguration, never something to show users.
      const isTokenError = /token/i.test(reason);
      throw new AppsScriptError(`Apps Script rejected ${action}: ${isTokenError ? 'token error' : reason.slice(0, 200)}`, {
        status: isTokenError ? 502 : 400,
        userMessage: isTokenError ? undefined : reason.slice(0, 200)
      });
    }
    return result;
  }

  return { read, write };
}
