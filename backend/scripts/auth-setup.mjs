/**
 * Set the dashboard sign-in ID and password.
 *
 *   npm run auth:setup
 *
 * Asks for a sign-in ID (a username, email or phone) and a password, then writes to
 * backend/.env:
 *   AUTH_USER_ID, AUTH_PASSWORD_HASH, AUTH_SESSION_SECRET
 * Other lines in .env are kept; the old AUTH_PHONE and AUTH_TOTP_SECRET lines are removed.
 * Copy the same three values into Vercel (backend project → Settings →
 * Environment Variables) and redeploy.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { hashPassword, normalizeLoginId } from '../lib/password.js';

const ENV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
const MIN_PASSWORD = 8;

function ask(question, { hidden = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Hide typed characters: print the prompt once, then swallow echo.
      rl._writeToOutput = text => {
        if (text.includes(question)) rl.output.write(question);
      };
    }
    rl.question(question, answer => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

function upsertEnv(values) {
  const existing = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/) : [];
  const remaining = new Map(Object.entries(values));
  const dropKeys = new Set(['AUTH_PHONE', 'AUTH_TOTP_SECRET', 'AUTH_CHALLENGE_SECRET', 'OTP_PROVIDER']);

  const lines = [];
  for (const line of existing) {
    const key = line.split('=')[0].trim();
    if (remaining.has(key)) {
      lines.push(`${key}=${remaining.get(key)}`);
      remaining.delete(key);
    } else if (!dropKeys.has(key) && !/^#.*(password|Password)/.test(line)) {
      lines.push(line);
    }
  }
  for (const [key, value] of remaining) lines.push(`${key}=${value}`);

  fs.writeFileSync(ENV_PATH, `${lines.join('\n').replace(/\n+$/, '')}\n`, { mode: 0o600 });
}

async function main() {
  console.log('\nHousr dashboard sign-in setup\n');

  const userId = normalizeLoginId(await ask('Sign-in ID (a username, email or phone, e.g. housr-pricing): '));
  if (!userId || userId.length > 100) throw new Error('The ID must be 1 to 100 characters');

  const password = await ask(`Password (at least ${MIN_PASSWORD} characters): `, { hidden: true });
  if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  if (password.length > 256) throw new Error('Password must be at most 256 characters');
  const confirm = await ask('Repeat password: ', { hidden: true });
  if (confirm !== password) throw new Error('Passwords do not match');

  const values = {
    AUTH_USER_ID: userId,
    AUTH_PASSWORD_HASH: await hashPassword(password),
    AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex')
  };
  upsertEnv(values);

  console.log(`\nSaved to ${ENV_PATH}`);
  console.log(`Sign in with ID "${userId}" and the password you just typed.\n`);
  console.log('In Vercel → backend project → Settings → Environment Variables (Production),');
  console.log('set these three to the values now in backend/.env, then redeploy:');
  for (const key of Object.keys(values)) console.log(`  - ${key}`);
  console.log('\nKeep backend/.env private. Never commit it or paste it into docs.\n');
}

main().catch(err => {
  console.error(`\nSetup failed: ${err.message}\n`);
  process.exit(1);
});
