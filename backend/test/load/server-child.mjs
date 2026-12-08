/**
 * Child process for the load test: the real app with a stubbed Apps Script.
 * Never calls the real Apps Script. Configured only through the env passed by run-load.mjs.
 */

import { createApp, loadConfig } from '../../app.js';

const latencyMs = Number(process.env.STUB_LATENCY_MS || 5);
const cacheTtlMs = Number(process.env.CACHE_TTL_MS || 0);

// ~50 pricing rows, similar in size to a real response.
const rows = Array.from({ length: 50 }, (_, i) => ({
  property: `Housr Property ${i}`,
  city: 'Pune',
  site: ['housr', 'makemytrip', 'goibibo'][i % 3],
  stay_date: '2026-12-08',
  price: 1000 + i * 25,
  captured_at: '2026-12-08T06:00:00.000Z'
}));
const body = JSON.stringify({ ok: true, data: rows });
let upstreamCalls = 0;

function stubFetch(url, init = {}) {
  upstreamCalls += 1;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })), latencyMs);
    init.signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(init.signal.reason);
    }, { once: true });
  });
}

const config = loadConfig(process.env);
if (config.problems.length) {
  console.error(`config problems: ${config.problems.join(', ')}`);
  process.exit(1);
}

const app = createApp(config, {
  fetchImpl: stubFetch,
  requestLimit: 1e9,
  authAttemptLimit: 1e9,
  cacheTtlMs
});

const server = app.listen({ port: 0, host: '127.0.0.1', backlog: 4096 }, () => {
  process.send({ type: 'ready', port: server.address().port });
});
server.keepAliveTimeout = 65_000;

process.on('message', (message) => {
  if (message?.type === 'memory') {
    if (message.gc && global.gc) {
      global.gc();
      global.gc();
    }
    const { rss, heapUsed } = process.memoryUsage();
    process.send({ type: 'memory', rss, heapUsed, upstreamCalls });
  }
  if (message?.type === 'stop') server.close(() => process.exit(0));
});
