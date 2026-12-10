/**
 * One-off import of comp sets (competitors + rate rules) into the Google Sheet.
 *
 *   node scripts/import-compsets.mjs <file.json> [--dry-run]
 *
 * file.json: { "competitors": [...], "rules": [...] } (fields as in the Comp_Set / Rate_Rules tabs).
 * Re-running is safe: rows are matched by comp_id / housr_property and updated in place;
 * OTA links already added in the dashboard are kept.
 * Reads APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN from backend/.env. Prints no secrets.
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { createAppsScriptClient } from '../lib/appsScript.js';

const file = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
if (!file) {
  console.error('Usage: node scripts/import-compsets.mjs <file.json> [--dry-run]');
  process.exit(2);
}
const data = JSON.parse(await readFile(file, 'utf8'));
const competitors = Array.isArray(data.competitors) ? data.competitors : [];
const rules = Array.isArray(data.rules) ? data.rules : [];
console.log(`${competitors.length} competitors, ${rules.length} rate rules in ${file}`);
if (dryRun) process.exit(0);

const url = (process.env.APPS_SCRIPT_URL || '').trim();
const token = (process.env.APPS_SCRIPT_TOKEN || '').trim();
if (!url || !token) {
  console.error('APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN must be set in backend/.env');
  process.exit(2);
}
const client = createAppsScriptClient({ url, token, timeoutMs: 120_000 });
const BATCH = 15;
let added = 0; let updated = 0; let failed = 0;
for (let i = 0; i < Math.max(competitors.length, 1); i += BATCH) {
  const part = competitors.slice(i, i + BATCH);
  const result = await client.write('importCompSets', { competitors: part, rules: i === 0 ? rules : [] }).catch(err => ({ error: err }));
  if (result.error) {
    failed += part.length;
    console.error(`batch ${i / BATCH + 1}: ${result.error.userMessage || result.error.message}`);
    continue;
  }
  added += result.added || 0; updated += result.updated || 0;
  if (i === 0) console.log(`rate rules saved: ${result.rules}`);
}
console.log(`competitors added: ${added}, updated: ${updated}, failed: ${failed}`);
process.exit(failed ? 1 : 0);
