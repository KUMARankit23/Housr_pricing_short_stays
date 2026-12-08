/**
 * Generate sign-in credentials for the dashboard.
 *
 *   npm run auth:setup
 *
 * Asks for the phone number and a new password, then writes to backend/.env:
 *   AUTH_PHONE, AUTH_PASSWORD_HASH, AUTH_SESSION_SECRET, AUTH_TOTP_SECRET
 * and prints the authenticator-app setup key. Other lines in .env are kept.
 * Copy the same four values into Vercel (backend project → Settings →
 * Environment Variables) and redeploy.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import { hashPassword, normalizePhone } from '../lib/password.js';
import { generateTotpSecret, otpauthUri } from '../lib/totp.js';

const ENV_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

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
  const replacedKeys = new Set(['AUTH_CHALLENGE_SECRET', 'OTP_PROVIDER']);

  const lines = [];
  for (const line of existing) {
    const key = line.split('=')[0].trim();
    if (remaining.has(key)) {
      lines.push(`${key}=${remaining.get(key)}`);
      remaining.delete(key);
    } else if (!replacedKeys.has(key) && !/^#.*(password|Password)/.test(line)) {
      lines.push(line);
    }
  }
  for (const [key, value] of remaining) lines.push(`${key}=${value}`);

  fs.writeFileSync(ENV_PATH, `${lines.join('\n').replace(/\n+$/, '')}\n`, { mode: 0o600 });
}

async function main() {
  console.log('\nHousr dashboard sign-in setup\n');

  const phone = normalizePhone(await ask('Phone number used to sign in (e.g. +91XXXXXXXXXX): '));
  if (!/^\+\d{8,15}$/.test(phone)) {
    throw new Error('Phone number must look like +91XXXXXXXXXX');
  }

  const password = await ask('New password (min 12 characters): ', { hidden: true });
  if (password.length < 12) throw new Error('Password must be at least 12 characters');
  const confirm = await ask('Repeat password: ', { hidden: true });
  if (confirm !== password) throw new Error('Passwords do not match');

  const totpSecret = generateTotpSecret();
  const values = {
    AUTH_PHONE: phone,
    AUTH_PASSWORD_HASH: await hashPassword(password),
    AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    AUTH_TOTP_SECRET: totpSecret
  };
  upsertEnv(values);

  console.log(`\nSaved to ${ENV_PATH}\n`);
  console.log('1) Add this account to Google Authenticator / Authy / Microsoft Authenticator:');
  console.log('   Choose "Enter a setup key", type: time-based');
  console.log(`   Account: Housr Dashboard (${phone})`);
  console.log(`   Key:     ${totpSecret.match(/.{1,4}/g).join(' ')}`);
  console.log(`   (or open this link on your phone: ${otpauthUri({ secret: totpSecret, account: phone, issuer: 'Housr Dashboard' })})`);
  console.log('\n2) In Vercel → backend project → Settings → Environment Variables (Production),');
  console.log('   set these four to the values now in backend/.env, then redeploy:');
  for (const key of Object.keys(values)) console.log(`   - ${key}`);
  console.log('\nKeep backend/.env private. Never commit it or paste it into docs.\n');
}

main().catch(err => {
  console.error(`\nSetup failed: ${err.message}\n`);
  process.exit(1);
});
