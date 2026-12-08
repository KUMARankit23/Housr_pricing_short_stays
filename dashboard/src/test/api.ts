// Tiny fetch router for tests: every request the dashboard makes goes through here.
export interface RecordedCall {
  method: string;
  path: string;
  url: string;
  headers: Headers;
  body: unknown;
}

export type RouteResult = { status?: number; body?: unknown } | Response;
export type RouteHandler = (call: RecordedCall) => RouteResult | Promise<RouteResult>;

let routes = new Map<string, RouteHandler>();
let fallback: RouteHandler | null = null;
export const calls: RecordedCall[] = [];

export function resetApi() {
  routes = new Map();
  fallback = null;
  calls.length = 0;
}

/** Register handlers keyed by "METHOD /api/path" (query string ignored). Static bodies are wrapped as 200 JSON. */
export function mockApi(table: Record<string, RouteHandler | RouteResult | unknown>, otherwise?: RouteHandler) {
  for (const [key, value] of Object.entries(table)) {
    routes.set(key, typeof value === 'function'
      ? value as RouteHandler
      : () => (value instanceof Response || (value !== null && typeof value === 'object' && 'body' in (value as object) && 'status' in (value as object))
        ? value as RouteResult
        : { status: 200, body: value }));
  }
  if (otherwise) fallback = otherwise;
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function apiFetchDelegate(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(raw, 'http://localhost');
  const method = (init.method ?? 'GET').toUpperCase();
  let body: unknown = init.body;
  if (typeof init.body === 'string') {
    try { body = JSON.parse(init.body); } catch { body = init.body; }
  }
  const call: RecordedCall = { method, path: url.pathname, url: url.pathname + url.search, headers: new Headers(init.headers), body };
  calls.push(call);
  const handler = routes.get(`${method} ${url.pathname}`) ?? fallback;
  if (!handler) return json(404, { error: `No mock for ${method} ${url.pathname}` });
  const result = await handler(call);
  if (result instanceof Response) return result;
  return json(result.status ?? 200, result.body ?? null);
}

export const callsTo = (method: string, path: string) => calls.filter(c => c.method === method && c.path === path);
