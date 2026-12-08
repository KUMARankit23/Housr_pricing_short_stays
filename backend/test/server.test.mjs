/**
 * Smoke test for server.js: started as a child process from an empty temp
 * directory (so dotenv finds no .env) with an explicit, minimal environment.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import path from 'path';
import net from 'net';
import { makeEnv } from './helpers.mjs';

const SERVER = fileURLToPath(new URL('../server.js', import.meta.url));

async function freePort() {
  return new Promise(resolve => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function runServer(extraEnv) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'housr-server-'));
  const port = await freePort();
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    PORT: String(port),
    ...extraEnv
  };
  const child = spawn(process.execPath, [SERVER], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', d => { stdout += d; });
  child.stderr.on('data', d => { stderr += d; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start: ${stdout} ${stderr}`)), 10_000);
    child.stdout.on('data', () => {
      if (stdout.includes('listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on('exit', code => reject(new Error(`exited ${code}: ${stderr}`)));
  });
  return {
    port,
    get stdout() { return stdout; },
    get stderr() { return stderr; },
    async stop() {
      child.kill();
      await new Promise(resolve => child.once('exit', resolve));
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  };
}

test('server.js without configuration: starts, warns with variable names only, answers 503', async () => {
  const server = await runServer({ NODE_ENV: 'test', APPS_SCRIPT_TOKEN: 'shortsecret' });
  try {
    const health = await fetch(`http://localhost:${server.port}/api/health`);
    assert.equal(health.status, 503);
    assert.match(server.stderr, /Missing or invalid environment variables: APPS_SCRIPT_URL, APPS_SCRIPT_TOKEN/);
    assert.doesNotMatch(server.stderr + server.stdout, /shortsecret/);
  } finally {
    await server.stop();
  }
});

test('server.js with a full configuration: health 200, no warnings, secrets not printed', async () => {
  const env = await makeEnv({ NODE_ENV: 'test' });
  const server = await runServer(env);
  try {
    const health = await fetch(`http://localhost:${server.port}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(server.stderr, '');
    assert.match(server.stdout, /Allowed dashboard origins: https:\/\/dashboard\.example\.com/);
    for (const key of ['APPS_SCRIPT_TOKEN', 'AUTH_SESSION_SECRET', 'AUTH_TOTP_SECRET', 'AUTH_PASSWORD_HASH']) {
      assert.ok(!server.stdout.includes(env[key]), key);
    }
  } finally {
    await server.stop();
  }
});
