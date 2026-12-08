/**
 * Load / soak test (not part of `npm test`). Run with: npm run test:load
 *
 * Starts the app in a child process with a stubbed Apps Script on a random port and
 * drives it with autocannon. Reports p50/p95/p99 latency, req/s, errors and the
 * child's RSS / heap before and after each round (memory-leak check).
 *
 * Scenarios:
 *   1. fast stub (5 ms), cache off  — /api/health and /api/pricing at 100 / 500 / 1000
 *      connections, repeated LOAD_ROUNDS times (default 3) for the memory check.
 *   2. realistic stub (2.5 s), cache off — /api/pricing only.
 *   3. realistic stub (2.5 s), cache on (60 s TTL) — /api/pricing only.
 *
 * Env: LOAD_DURATION (s, default 10), LOAD_ROUNDS (default 3),
 *      LOAD_CONCURRENCY (default "100,500,1000"), LOAD_SCENARIOS (default "1,2,3"),
 *      LOAD_OUT (optional path for a JSON copy of the results).
 */

import { fork } from 'child_process';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import fs from 'fs';
import autocannon from 'autocannon';
import { createToken } from '../../lib/tokens.js';
import { hashPassword } from '../../lib/password.js';
import { generateTotpSecret } from '../../lib/totp.js';

const DURATION = Number(process.env.LOAD_DURATION || 10);
const ROUNDS = Number(process.env.LOAD_ROUNDS || 3);
const CONCURRENCY = (process.env.LOAD_CONCURRENCY || '100,500,1000').split(',').map(Number);
const SCENARIOS = (process.env.LOAD_SCENARIOS || '1,2,3').split(',').map(Number);
const SLA = { '/api/health': 200, '/api/pricing': 500 };
const PHONE = '+919999900000';
const CHILD = fileURLToPath(new URL('./server-child.mjs', import.meta.url));

const baseEnv = {
  NODE_ENV: 'test',
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/load-test-stub/exec',
  APPS_SCRIPT_TOKEN: crypto.randomBytes(24).toString('hex'),
  AUTH_PHONE: PHONE,
  AUTH_PASSWORD_HASH: await hashPassword(crypto.randomBytes(12).toString('hex')),
  AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  AUTH_TOTP_SECRET: generateTotpSecret(),
  FRONTEND_ORIGINS: ''
};

function sessionCookie() {
  const now = Math.floor(Date.now() / 1000);
  const token = createToken(baseEnv.AUTH_SESSION_SECRET, 'session', { sub: PHONE, iat: now, seen: now, exp: now + 8 * 3600 });
  return `housr_session=${token}`;
}

async function startChild({ latencyMs, cacheTtlMs }) {
  const child = fork(CHILD, [], {
    execArgv: ['--expose-gc'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...baseEnv, STUB_LATENCY_MS: String(latencyMs), CACHE_TTL_MS: String(cacheTtlMs) },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc']
  });
  const port = await new Promise((resolve, reject) => {
    child.once('message', m => (m.type === 'ready' ? resolve(m.port) : reject(new Error('bad child message'))));
    child.once('exit', code => reject(new Error(`child exited ${code}`)));
  });
  return {
    port,
    memory: (gc = true) => new Promise(resolve => {
      const onMessage = (m) => {
        if (m.type === 'memory') {
          child.off('message', onMessage);
          resolve(m);
        }
      };
      child.on('message', onMessage);
      child.send({ type: 'memory', gc });
    }),
    stop: () => new Promise(resolve => {
      child.once('exit', resolve);
      child.send({ type: 'stop' });
      setTimeout(() => child.kill(), 5_000).unref();
    })
  };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

async function hit(port, path, connections, cookie) {
  const latencies = [];
  const instance = autocannon({
    url: `http://127.0.0.1:${port}${path}`,
    connections,
    duration: DURATION,
    timeout: 30,
    headers: cookie ? { cookie } : {}
  });
  instance.on('response', (client, statusCode, bytes, responseTime) => latencies.push(responseTime));
  const result = await instance;
  latencies.sort((a, b) => a - b);
  return {
    path,
    connections,
    requests: result.requests.total,
    rps: Math.round(result.requests.average),
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
    max: latencies.at(-1) ?? NaN,
    non2xx: result.non2xx,
    errors: result.errors,
    timeouts: result.timeouts
  };
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const ms = (value) => (Number.isFinite(value) ? `${value.toFixed(1)}` : 'n/a');

function printRows(title, rows) {
  console.log(`\n### ${title}\n`);
  console.log('| round | endpoint | conns | p50 ms | p95 ms | p99 ms | max ms | req/s | total | non-2xx | errors | timeouts | SLA p95 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    const sla = SLA[r.path];
    const verdict = r.p95 < sla ? `PASS (<${sla})` : `FAIL (≥${sla})`;
    console.log(`| ${r.round ?? '-'} | ${r.path} | ${r.connections} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.p99)} | ${ms(r.max)} | ${r.rps} | ${r.requests} | ${r.non2xx} | ${r.errors} | ${r.timeouts} | ${verdict} |`);
  }
}

const report = { duration: DURATION, rounds: ROUNDS, concurrency: CONCURRENCY, node: process.version, platform: process.platform, scenarios: {} };

async function scenario(id, title, { latencyMs, cacheTtlMs, paths, rounds }) {
  if (!SCENARIOS.includes(id)) return;
  console.log(`\n== Scenario ${id}: ${title} ==`);
  const child = await startChild({ latencyMs, cacheTtlMs });
  const cookie = sessionCookie();
  const rows = [];
  const memory = [];
  try {
    const initial = await child.memory();
    memory.push({ when: 'start', rss: initial.rss, heapUsed: initial.heapUsed });
    for (let round = 1; round <= rounds; round += 1) {
      for (const connections of CONCURRENCY) {
        for (const path of paths) {
          process.stdout.write(`  round ${round} ${path} @${connections} … `);
          const row = { round, ...(await hit(child.port, path, connections, path === '/api/health' ? null : cookie)) };
          rows.push(row);
          console.log(`p95 ${ms(row.p95)} ms, ${row.rps} req/s, errors ${row.errors}, non-2xx ${row.non2xx}`);
        }
      }
      await new Promise(resolve => setTimeout(resolve, 1_000));
      const after = await child.memory();
      memory.push({ when: `after round ${round}`, rss: after.rss, heapUsed: after.heapUsed, upstreamCalls: after.upstreamCalls });
    }
  } finally {
    await child.stop();
  }
  printRows(title, rows);
  console.log('\n| memory (child, after GC) | RSS | heap used | upstream calls so far |');
  console.log('|---|---|---|---|');
  for (const m of memory) console.log(`| ${m.when} | ${mb(m.rss)} | ${mb(m.heapUsed)} | ${m.upstreamCalls ?? 0} |`);
  if (memory.length >= 3) {
    const [, first, ...rest] = memory;
    const last = rest.at(-1) ?? first;
    const growth = (last.heapUsed - first.heapUsed) / first.heapUsed;
    console.log(`\nHeap after round 1 → after round ${rounds}: ${mb(first.heapUsed)} → ${mb(last.heapUsed)} (${(growth * 100).toFixed(1)}%). ` +
      `${Math.abs(growth) < 0.25 ? 'Stable: no leak detected.' : 'Growing: investigate a possible leak.'}`);
  }
  report.scenarios[id] = { title, latencyMs, cacheTtlMs, rows, memory };
}

console.log(`Load test: ${DURATION}s per run, concurrency ${CONCURRENCY.join('/')}, ${ROUNDS} rounds, node ${process.version} on ${process.platform}`);

await scenario(1, 'fast stub (5 ms), cache off', { latencyMs: 5, cacheTtlMs: 0, paths: ['/api/health', '/api/pricing'], rounds: ROUNDS });
await scenario(2, 'realistic stub (2.5 s), cache off', { latencyMs: 2_500, cacheTtlMs: 0, paths: ['/api/pricing'], rounds: 1 });
await scenario(3, 'realistic stub (2.5 s), cache on (60 s TTL, coalescing)', { latencyMs: 2_500, cacheTtlMs: 60_000, paths: ['/api/pricing'], rounds: 1 });

if (process.env.LOAD_OUT) fs.writeFileSync(process.env.LOAD_OUT, JSON.stringify(report, null, 2));
