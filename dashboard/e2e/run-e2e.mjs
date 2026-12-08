#!/usr/bin/env node
// End-to-end tests for the Housr dashboard, driven through real Chrome and Edge with playwright-core.
//
// 1. Builds the dashboard (production build) into a temp directory.
// 2. Starts the real backend app (backend/app.js) in-process with generated test credentials,
//    a fake Apps Script (stubbed fetchImpl, fixture data) and a controllable clock.
// 3. Serves the build from a tiny static server that proxies /api to the backend (same origin, like Vercel).
// 4. Runs the journeys below in each browser and prints a result table. Failure screenshots go to e2e/artifacts/.
//
// Nothing here talks to the real Apps Script, MakeMyTrip or Goibibo: every non-127.0.0.1 request is aborted.
// Env: E2E_BROWSERS=Chrome,Edge   E2E_HEADED=1   E2E_ONLY_CORE=1 (core journey only)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { createApp, loadConfig, SESSION_COOKIE } from '../../backend/app.js';
import { hashPassword } from '../../backend/lib/password.js';
import { generateTotpSecret, totpAt, currentCounter } from '../../backend/lib/totp.js';
import * as fx from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dashboardDir = path.resolve(here, '..');
const artifactsDir = path.join(here, 'artifacts');

const BROWSERS = [
  { name: 'Chrome', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  { name: 'Edge', executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }
].filter(b => !process.env.E2E_BROWSERS || process.env.E2E_BROWSERS.split(',').includes(b.name));

const DESKTOP = { width: 1366, height: 900 };
const MOBILE = { width: 375, height: 812 };
const TABLET = { width: 768, height: 1024 };

const PHONE = '+919999900000';
const PHONE_INPUT = '99999 00000';
const PASSWORD = `e2e-${crypto.randomBytes(9).toString('base64url')}`;
const TOTP_SECRET = generateTotpSecret();
const TODAY = fx.todayIST();
const HOUR = 3600_000;

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
class AssertionError extends Error {}
function ok(condition, message) {
  if (!condition) throw new AssertionError(message);
}
function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new AssertionError(`${message}\n    expected: ${e}\n    actual:   ${a}`);
}
async function waitFor(check, message, timeout = 10_000) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    try {
      last = await check();
      if (last) return last;
    } catch (err) {
      last = err;
    }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new AssertionError(`Timed out: ${message}${last instanceof Error ? ` (${last.message})` : ''}`);
}
async function waitText(locator, text, message = `text "${text}"`) {
  return waitFor(async () => (await locator.first().textContent())?.includes(text), message);
}

// ---------------------------------------------------------------------------
// Fake Apps Script + backend + static server
// ---------------------------------------------------------------------------
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function createFakeAppsScript() {
  const state = { properties: fx.propertyRows(), nextId: 6, writes: [], reads: [], outbound: [] };
  async function fetchImpl(target, init = {}) {
    const url = new URL(String(target));
    state.outbound.push(url.origin);
    if (url.origin !== 'https://script.google.com') throw new Error(`Unexpected outbound request to ${url.origin}`);
    if ((init.method ?? 'GET') === 'POST') {
      const body = JSON.parse(init.body);
      state.writes.push(body);
      if (body.action === 'addProperty') {
        const property = { property_id: `P${state.nextId++}`, property_name: body.property_name, city: body.city, is_active: true, housr_url: '', makemytrip_url: '', goibibo_url: '' };
        state.properties.push(property);
        return jsonResponse({ ok: true, data: { property_id: property.property_id } });
      }
      if (body.action === 'updateProperty') {
        const property = state.properties.find(p => p.property_id === body.property_id);
        if (!property) return jsonResponse({ ok: false, error: 'Property not found' });
        Object.assign(property, body.updates);
        return jsonResponse({ ok: true, data: property });
      }
      return jsonResponse({ ok: false, error: `Unknown action ${body.action}` });
    }
    const action = url.searchParams.get('action');
    state.reads.push(action);
    const data = {
      properties: state.properties,
      pricing: fx.pricingRows(TODAY),
      trends: {},
      reviews: fx.reviewSnapshots(TODAY),
      reviewLog: fx.reviewLog(TODAY),
      ratingHistory: fx.ratingHistory(TODAY)
    }[action];
    if (data === undefined) return jsonResponse({ ok: false, error: 'unknown action' });
    return jsonResponse(action === 'reviews' ? data : { ok: true, data });
  }
  return { state, fetchImpl };
}

const clock = {
  now: Date.now(),
  advance(ms) { this.now += ms; }
};

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

function createStaticServer(distDir, getApiPort) {
  return http.createServer((req, res) => {
    if (req.url.startsWith('/api/') || req.url === '/api') {
      const proxied = http.request({ host: '127.0.0.1', port: getApiPort(), path: req.url, method: req.method, headers: req.headers }, upstream => {
        res.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.pipe(res);
      });
      proxied.on('error', () => { res.writeHead(502); res.end(); });
      req.pipe(proxied);
      return;
    }
    const clean = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(distDir, path.normalize(clean).replace(/^([/\\])+/, ''));
    if (!file.startsWith(distDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// Expected values derived from the fixtures
// ---------------------------------------------------------------------------
function comparisonKeys(rows, from, to, site) {
  const keys = new Set();
  const bySite = new Set();
  for (const r of rows) {
    if (r.checkin < from || r.checkin > to) continue;
    const key = `${r.property}|${r.city}|${r.checkin}`;
    keys.add(key);
    if (r.site === site) bySite.add(key);
  }
  return { all: keys, withSite: bySite };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function readDownload(download, label) {
  const target = path.join(artifactsDir, 'downloads', label, download.suggestedFilename());
  fs.mkdirSync(path.dirname(target), { recursive: true });
  await download.saveAs(target);
  const bytes = fs.readFileSync(target);
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const rows = parseCsv(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  return { name: download.suggestedFilename(), bom, header: rows[0] ?? [], rows: rows.slice(1) };
}

// ---------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------
let BASE = '';
const currentCode = () => totpAt(TOTP_SECRET, currentCounter(clock.now));
const wrongCode = () => (currentCode() === '000000' ? '111111' : '000000');
const headerTitle = page => page.locator('header h1');

async function signIn(page, { goto = true } = {}) {
  clock.advance(31_000); // a fresh TOTP step each time (the backend rejects replayed codes)
  if (goto) await page.goto(BASE);
  await page.getByLabel('Phone Number').waitFor();
  await page.getByLabel('Phone Number').fill(PHONE_INPUT);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.getByLabel('Authenticator Code').fill(currentCode());
  await page.getByRole('button', { name: 'Verify' }).click();
  await headerTitle(page).waitFor();
  await settle(page);
}

/** Wait until the overview's first round of API calls is done (so a clock jump cannot race them). */
async function settle(page) {
  await page.getByRole('region', { name: 'Overview metrics' }).waitFor().catch(() => undefined);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(600);
}

async function goToPage(page, label, title) {
  const desktopNav = page.getByRole('complementary', { name: 'Primary navigation' });
  if (await desktopNav.isVisible()) {
    await desktopNav.getByRole('button', { name: label, exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('dialog', { name: 'Primary navigation' }).getByRole('button', { name: label, exact: true }).click();
  }
  await waitFor(async () => (await headerTitle(page).textContent()) === title, `page title "${title}"`);
}

/** Click, and if that fails, say what is painted over the element (e.g. a menu hidden under another card). */
async function clickUncovered(locator) {
  try {
    await locator.click({ timeout: 4_000 });
  } catch (err) {
    const hit = await locator.evaluate(el => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top && !el.contains(top) ? `${top.tagName.toLowerCase()}.${String(top.className).slice(0, 50)}` : null;
    }).catch(() => null);
    throw new AssertionError(hit ? `"${await locator.textContent()}" is covered by <${hit}>` : err.message);
  }
}

async function download(page, trigger, label) {
  const pending = page.waitForEvent('download', { timeout: 10_000 });
  pending.catch(() => undefined);
  await trigger();
  const dl = await pending;
  return readDownload(dl, label);
}

const PAGES = [
  ['Overview', 'Dashboard Overview', 'overview'],
  ['Property Pricing', 'Property Pricing', 'pricing'],
  ['Property Management', 'Property Management', 'management'],
  ['Historical Analytics', 'Historical Analytics', 'analytics'],
  ['Pricing Intelligence', 'Pricing Intelligence', 'intelligence'],
  ['Ratings & Reviews', 'Ratings & Reviews', 'ratings'],
  ['Collection Logs', 'Collection Logs', 'logs'],
  ['Settings', 'Settings & Configuration', 'settings']
];

// ---------------------------------------------------------------------------
// Journeys
// ---------------------------------------------------------------------------
async function coreJourney({ page, appsScript, label, log }) {
  const mutations = [];
  page.on('request', req => {
    if (/\/api\/properties/.test(req.url()) && req.method() !== 'GET') {
      mutations.push({ method: req.method(), path: new URL(req.url()).pathname, body: req.postDataJSON(), csrf: req.headers()['x-requested-with'] });
    }
  });

  // --- Sign in: wrong password, wrong code, success
  await page.goto(BASE);
  await page.getByLabel('Phone Number').fill(PHONE_INPUT);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await waitText(page.getByRole('alert'), 'Phone number or password is incorrect.');
  ok(!(await page.getByLabel('Authenticator Code').isVisible()), 'stays on step 1 after a wrong password');
  log('wrong password rejected');

  clock.advance(31_000);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign In' }).click();
  const codeInput = page.getByLabel('Authenticator Code');
  await codeInput.waitFor();
  ok(await codeInput.evaluate(el => el === document.activeElement), 'code input is focused');
  await codeInput.fill(wrongCode());
  await page.getByRole('button', { name: 'Verify' }).click();
  await waitText(page.getByRole('alert'), 'That code is not valid. Check your authenticator app.');
  eq(await codeInput.inputValue(), '', 'wrong code is cleared');
  log('wrong code rejected');
  await codeInput.fill(currentCode());
  await page.getByRole('button', { name: 'Verify' }).click();
  await waitFor(async () => (await headerTitle(page).textContent()) === 'Dashboard Overview', 'overview after sign-in');
  const cookies = await page.context().cookies();
  const session = cookies.find(c => c.name === SESSION_COOKIE);
  ok(session && session.httpOnly && session.sameSite === 'Lax', 'session cookie is HttpOnly + SameSite=Lax');
  ok(!(await page.evaluate(() => document.cookie)).includes(SESSION_COOKIE), 'session cookie is not readable from JS');
  log('signed in');

  // --- Overview shows tonight
  const bar = page.getByRole('region', { name: 'Stay date' });
  await bar.getByText('Tonight', { exact: true }).waitFor();
  eq(await bar.getByLabel('Check-in date').inputValue(), TODAY, 'defaults to tonight (IST)');
  await waitText(page.locator('#tonight-hero'), 'Housr is the cheapest on 1 of 3 comparable properties');
  await waitText(page.locator('#tonight-hero').locator('..').locator('..'), '₹3,050');
  const trendCsv = await download(page, async () => {
    await page.getByRole('button', { name: 'Download CSV' }).first().click();
    await clickUncovered(page.getByRole('menuitem', { name: /Average price by stay night/ }));
  }, label);
  eq([trendCsv.name, trendCsv.header, trendCsv.rows.length], [
    `housr-overview-stay-night-trend_${fx.addDays(TODAY, -13)}-to-${TODAY}.csv`,
    ['Night', 'Avg Housr final', 'Avg MakeMyTrip final', 'Avg Goibibo final'],
    14
  ], 'overview trend CSV (last menu item is clickable)');
  log('overview shows tonight + trend CSV');

  // --- Arrows
  await bar.getByRole('button', { name: 'Previous night' }).click();
  eq(await bar.getByLabel('Check-in date').inputValue(), fx.addDays(TODAY, -1), 'previous night');
  await bar.getByText('Last night', { exact: true }).waitFor();
  await bar.getByRole('button', { name: 'Next night' }).click();
  await bar.getByRole('button', { name: 'Next night' }).click();
  eq(await bar.getByLabel('Check-in date').inputValue(), fx.addDays(TODAY, 1), 'next night x2');
  await bar.getByText('Tomorrow', { exact: true }).waitFor();
  await page.getByText(/No prices collected for/).waitFor();
  await bar.getByRole('button', { name: 'Tonight' }).click();
  eq(await bar.getByLabel('Check-in date').inputValue(), TODAY, 'Tonight button');
  log('arrows step nights');

  // --- 14-night strip
  const strip = bar.getByRole('list', { name: 'Recent nights' }).getByRole('button');
  eq(await strip.count(), 14, '14-night strip');
  eq(await strip.nth(13).getAttribute('aria-current'), 'date', 'tonight selected in strip');
  await strip.nth(12).click();
  eq(await bar.getByLabel('Check-in date').inputValue(), fx.addDays(TODAY, -1), 'strip click selects night');
  eq(await strip.nth(12).getAttribute('aria-current'), 'date', 'strip marks selection');
  await strip.nth(5).click();
  await bar.getByRole('button', { name: /Latest:/ }).click();
  eq(await bar.getByLabel('Check-in date').inputValue(), fx.addDays(TODAY, 2), 'jump to latest night with data');
  log('strip works');

  // --- Range mode
  await bar.getByRole('button', { name: 'Date range' }).click();
  await bar.getByRole('button', { name: '7d' }).click();
  const from = fx.addDays(TODAY, -6);
  eq([await bar.getByLabel('From check-in').inputValue(), await bar.getByLabel('To check-in').inputValue()], [from, TODAY], '7-day range');
  await waitText(bar, 'Check-ins between');
  log('range mode');

  // --- Property Pricing filters + CSV
  await goToPage(page, 'Property Pricing', 'Property Pricing');
  const expected = comparisonKeys(fx.pricingRows(TODAY), from, TODAY, 'makemytrip');
  const pager = page.getByRole('navigation', { name: 'Pricing table pagination' });
  await waitText(pager, `· ${expected.all.size} matching rows`);
  await page.getByLabel('Filter by OTA').selectOption('makemytrip');
  await waitText(pager, `· ${expected.withSite.size} matching rows`);
  ok((await page.evaluate(() => location.hash)).includes('ota=makemytrip'), 'filters are in the URL');
  eq(await page.getByRole('rowheader').count(), expected.withSite.size, 'table rows match the filter');
  const pricingCsv = await download(page, () => page.getByRole('button', { name: /Download CSV/ }).click(), label);
  eq(pricingCsv.name, `housr-property-pricing_${from}-to-${TODAY}_makemytrip.csv`, 'pricing CSV file name');
  ok(pricingCsv.bom, 'pricing CSV has a UTF-8 BOM');
  eq(pricingCsv.header.length, 28, 'pricing CSV column count');
  eq(pricingCsv.header.slice(0, 10), ['Property', 'City', 'Check-in', 'Housr final', 'MakeMyTrip final', 'Goibibo final', 'Lowest OTA', 'Lowest OTA final', 'Housr availability', 'Captured at (IST)'], 'pricing CSV columns');
  eq(pricingCsv.rows.length, expected.withSite.size, 'pricing CSV rows = fixture rows');
  eq(new Set(pricingCsv.rows.map(r => `${r[0]}|${r[1]}|${r[2]}`)).size, expected.withSite.size, 'pricing CSV rows are unique property-nights');
  ok(pricingCsv.rows.every(r => expected.withSite.has(`${r[0]}|${r[1]}|${r[2]}`)), 'pricing CSV rows are the fixture rows');
  await page.getByLabel('Filter by availability').selectOption('sold_out');
  await waitText(pager, '· 1 matching rows');
  log(`pricing filters + CSV (${pricingCsv.rows.length} rows)`);

  // --- Ratings drill-down all → city → property, then every CSV type
  await goToPage(page, 'Ratings & Reviews', 'Ratings & Reviews');
  const cities = page.getByRole('region', { name: 'Cities' });
  await cities.getByRole('button', { name: /Pune/ }).click();
  await page.getByRole('heading', { name: 'Properties in Pune' }).waitFor();
  await page.getByRole('table').getByText('Housr Wakad', { exact: true }).click();
  await page.getByRole('heading', { level: 2, name: 'Housr Wakad' }).waitFor();
  await page.waitForTimeout(300);
  eq(await page.locator('main').evaluate(m => m.scrollTop), 0, 'drilling into a property shows its header (scroll container back at the top)');
  ok(await page.evaluate(() => window.__xss === undefined), 'review HTML is not executed');
  await page.getByText('<img src=x onerror="window.__xss=1">').first().waitFor();
  const rFrom = fx.addDays(TODAY, -29);
  const R = `${rFrom}-to-${TODAY}`;
  const weeks = fx.weeksBetween(rFrom, TODAY).length;
  const inRange = d => d && d >= rFrom && d <= TODAY;
  const wakadReviews = fx.reviewLog(TODAY).filter(r => r.property === 'Housr Wakad' && inRange(r.stay_date || fx.istDay(r.first_seen))).length;
  const wakadHistory = fx.ratingHistory(TODAY).filter(h => h.property === 'Housr Wakad' && inRange(fx.istDay(h.captured_at))).length;
  const expectedRatings = [
    [`housr-ratings-summary-by-period_housr-wakad_weekly_${R}.csv`, 12, weeks],
    [`housr-ratings-summary-by-property_housr-wakad_weekly_${R}.csv`, 12, weeks],
    [`housr-ratings-summary-by-city_housr-wakad_weekly_${R}.csv`, 12, weeks],
    [`housr-reviews_housr-wakad_${R}.csv`, 15, wakadReviews],
    [`housr-rating-history_housr-wakad_${R}.csv`, 8, wakadHistory],
    [`housr-ratings-property-comparison_housr-wakad_${R}.csv`, 13, 1],
    [`housr-ratings-city-comparison_housr-wakad_${R}.csv`, 12, 3]
  ];
  for (let i = 0; i < expectedRatings.length; i++) {
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    const csv = await download(page, () => clickUncovered(page.getByRole('menuitem').nth(i)), label);
    const [name, columns, rows] = expectedRatings[i];
    eq([csv.name, csv.header.length, csv.rows.length], [name, columns, rows], `ratings export ${i + 1}`);
  }
  await page.getByRole('button', { name: /Back to Pune/ }).click();
  await page.getByRole('navigation', { name: 'Ratings scope' }).getByRole('button', { name: /All properties/ }).click();
  await cities.waitFor();
  log('ratings drill-down + 7 CSV exports');

  // --- Property Management: add + edit links (assert payloads)
  await goToPage(page, 'Property Management', 'Property Management');
  await page.getByRole('heading', { name: '4 active properties' }).waitFor();
  await page.getByRole('button', { name: 'Add property' }).click();
  await page.getByLabel('Property name').fill('Housr E2E Test');
  await page.getByLabel('City', { exact: true }).fill('Goa');
  await page.getByLabel('Housr link').fill('https://e2e.housrstays.com/stay');
  await page.getByRole('button', { name: 'Create property' }).click();
  await page.getByText('Housr E2E Test added.').waitFor();
  const createWrite = appsScript.state.writes.find(w => w.action === 'addProperty');
  eq({ property_name: createWrite?.property_name, city: createWrite?.city }, { property_name: 'Housr E2E Test', city: 'Goa' }, 'Apps Script addProperty payload');
  const newId = appsScript.state.properties.find(p => p.property_name === 'Housr E2E Test').property_id;
  eq(mutations[0], { method: 'POST', path: '/api/properties', body: { property_name: 'Housr E2E Test', city: 'Goa' }, csrf: 'housr-dashboard' }, 'browser POST payload');
  eq(mutations[1], { method: 'PUT', path: `/api/properties/${newId}`, body: { housr_url: 'https://e2e.housrstays.com/stay', makemytrip_url: '', goibibo_url: '' }, csrf: 'housr-dashboard' }, 'browser PUT payload for new links');
  await page.getByRole('heading', { name: '5 active properties' }).waitFor();

  const banjara = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Housr Banjara', exact: true }) });
  await banjara.getByRole('button', { name: /Edit links/ }).click();
  await page.getByLabel('MakeMyTrip link').fill('https://www.goibibo.com/hotels/banjara');
  await page.getByText("This doesn't look like a MakeMyTrip link.").waitFor();
  await page.getByRole('button', { name: 'Save links' }).click();
  await waitText(page.getByRole('alert'), 'Fix the highlighted links first.');
  eq(mutations.length, 2, 'no PUT for an invalid link');
  await page.getByLabel('MakeMyTrip link').fill('https://www.makemytrip.com/hotels/banjara');
  await page.getByRole('button', { name: 'Save links' }).click();
  await page.getByText('Links saved.').waitFor();
  eq(mutations[2], { method: 'PUT', path: '/api/properties/P2', body: { housr_url: 'https://housrstays.com/banjara', makemytrip_url: 'https://www.makemytrip.com/hotels/banjara', goibibo_url: '' }, csrf: 'housr-dashboard' }, 'browser PUT payload for edited links');
  const updateWrite = appsScript.state.writes.filter(w => w.action === 'updateProperty').pop();
  eq(updateWrite.updates, { housr_url: 'https://housrstays.com/banjara', makemytrip_url: 'https://www.makemytrip.com/hotels/banjara', goibibo_url: '' }, 'Apps Script updateProperty payload');
  await banjara.getByText('2/3 links').waitFor();
  log('property management add + edit');

  // --- Logout
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Phone Number').waitFor();
  eq(await page.evaluate(() => fetch('/api/auth/me').then(r => r.status)), 401, 'session is gone after logout');
  log('signed out');

  // reset store for the next browser
  appsScript.state.properties = fx.propertyRows();
  appsScript.state.writes.length = 0;
}

async function responsiveJourney({ page, log }, viewport) {
  const violations = [];
  const measure = async where => {
    const m = await page.evaluate(() => {
      const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
      const targets = [...document.querySelectorAll('.btn-primary, button[type="submit"], button[aria-label="Open navigation"]')]
        .filter(visible)
        .map(el => ({ label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40), h: Math.round(el.getBoundingClientRect().height), w: Math.round(el.getBoundingClientRect().width) }));
      return {
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        small: targets.filter(t => t.h < 44 || t.w < 44)
      };
    });
    if (m.scrollWidth > m.innerWidth) violations.push(`${where}: horizontal overflow ${m.scrollWidth}px > ${m.innerWidth}px`);
    if (m.scrollHeight > m.innerHeight) violations.push(`${where}: document scrolls (${m.scrollHeight}px > ${m.innerHeight}px), expected a single scroll container`);
    for (const t of m.small) violations.push(`${where}: tap target "${t.label}" is ${t.w}x${t.h}px (< 44px)`);
  };

  await page.goto(BASE);
  await page.getByLabel('Phone Number').waitFor();
  await measure('sign-in');
  await signIn(page, { goto: false });

  for (const [, title, hash] of PAGES) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await waitFor(async () => (await headerTitle(page).textContent()) === title, title);
    await page.waitForTimeout(400);
    await measure(title);
  }

  // Drawer
  const open = page.getByRole('button', { name: 'Open navigation' });
  ok(await open.isVisible(), 'menu button visible');
  ok(!(await page.getByRole('complementary', { name: 'Primary navigation' }).isVisible()), 'desktop sidebar hidden');
  await open.click();
  const drawer = page.getByRole('dialog', { name: 'Primary navigation' });
  await drawer.waitFor();
  const drawerBox = await drawer.boundingBox();
  ok(drawerBox && drawerBox.x >= 0 && drawerBox.x + drawerBox.width <= viewport.width, 'drawer fits the viewport');
  await drawer.getByRole('button', { name: 'Ratings & Reviews', exact: true }).click();
  await drawer.waitFor({ state: 'hidden' });
  await waitFor(async () => (await headerTitle(page).textContent()) === 'Ratings & Reviews', 'drawer navigation');
  await open.click();
  await drawer.waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  ok(await open.evaluate(el => el === document.activeElement), 'focus returns to the menu button');
  log('drawer opens, navigates, closes on Escape');

  if (violations.length) throw new AssertionError(`Responsive problems at ${viewport.width}x${viewport.height}:\n    - ${violations.join('\n    - ')}`);
  log('no overflow, single scroll container, 44px targets');
}

async function offlineJourney({ page, context, log }) {
  await signIn(page);
  await page.getByRole('region', { name: 'Overview metrics' }).waitFor();
  await page.waitForTimeout(5_500); // let the 5-second shared pricing request expire
  await context.setOffline(true);
  await goToPage(page, 'Property Pricing', 'Property Pricing');
  const alert = page.getByRole('alert').filter({ hasText: 'Pricing observations could not be loaded.' });
  await alert.waitFor();
  ok(await headerTitle(page).isVisible(), 'app shell still rendered while offline');
  await goToPage(page, 'Settings', 'Settings & Configuration');
  await page.getByText('Property configuration could not be loaded.').waitFor();
  log('clear error while offline, no crash');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.getByText('Properties returned by GET /api/properties').waitFor();
  await goToPage(page, 'Property Pricing', 'Property Pricing');
  const retry = page.getByRole('button', { name: 'Retry' });
  if (await retry.isVisible()) await retry.click();
  await waitText(page.getByRole('navigation', { name: 'Pricing table pagination' }), 'matching rows');
  ok(!(await alert.isVisible()), 'error cleared after reconnecting');
  log('recovers when back online');
}

async function sessionJourney({ page, context, log }) {
  // Invalid cookie
  const { hostname, port } = new URL(BASE);
  await context.addCookies([{ name: SESSION_COOKIE, value: 'v1.e30.forged-signature', domain: hostname, path: '/', httpOnly: true }]);
  await page.goto(BASE);
  await page.getByLabel('Phone Number').waitFor();
  ok(!(await context.cookies()).some(c => c.name === SESSION_COOKIE), 'forged cookie is cleared by the server');
  log(`forged cookie → sign-in (port ${port})`);

  // Idle 8 h
  await signIn(page, { goto: false });
  clock.advance(8 * HOUR + 60_000);
  await goToPage(page, 'Settings', 'Settings & Configuration');
  await page.getByLabel('Phone Number').waitFor();
  log('idle 8 h → signed out on next request');

  // Activity keeps it alive past 8 h
  await signIn(page, { goto: false });
  for (let i = 0; i < 4; i++) {
    clock.advance(4 * HOUR);
    await goToPage(page, i % 2 ? 'Settings' : 'Property Management', i % 2 ? 'Settings & Configuration' : 'Property Management');
    await page.waitForTimeout(300);
    eq(await page.evaluate(() => fetch('/api/auth/me').then(r => r.status)), 200, `still signed in after ${(i + 1) * 4} h of activity`);
  }
  ok(await headerTitle(page).isVisible(), 'still in the dashboard after 16 h of activity');
  log('activity refresh keeps the session past 8 h');

  // Absolute 7 days
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, { goto: false });
  const started = clock.now;
  let lastOk = 0;
  for (let step = 1; step <= 28; step++) {
    clock.advance(6 * HOUR);
    const status = await page.evaluate(() => fetch('/api/auth/me').then(r => r.status));
    if (status === 200) lastOk = (clock.now - started) / HOUR;
    else break;
  }
  ok(lastOk >= 162 && lastOk < 168, `session lasted ${lastOk} h with activity (expected 162 h, cut at 168 h)`);
  await page.reload();
  await page.getByLabel('Phone Number').waitFor();
  log(`absolute 7-day limit (last good request at ${lastOk} h)`);
}

async function accessibilityJourney({ page, consoleErrors, log }) {
  const problems = [];
  const audit = async where => {
    const r = await page.evaluate(() => {
      const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
      const h1 = [...document.querySelectorAll('h1')].filter(visible).length;
      const unlabeled = [...document.querySelectorAll('input, select, textarea')]
        .filter(el => el.type !== 'hidden' && visible(el))
        .filter(el => !(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title))
        .map(el => el.outerHTML.slice(0, 100));
      const nameless = [...document.querySelectorAll('button, a[href]')]
        .filter(visible)
        .filter(el => !(el.textContent.trim() || el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('img[alt]')))
        .map(el => el.outerHTML.slice(0, 100));
      return { h1, unlabeled, nameless };
    });
    if (r.h1 !== 1) problems.push(`${where}: ${r.h1} h1 elements`);
    for (const u of r.unlabeled) problems.push(`${where}: unlabeled control ${u}`);
    for (const n of r.nameless) problems.push(`${where}: control without a name ${n}`);
  };
  const focusRing = async where => {
    await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => undefined);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
        return { ring, tag: el.tagName, label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30) };
      });
      if (f && !f.ring) problems.push(`${where}: no visible focus on <${f.tag.toLowerCase()}> "${f.label}"`);
    }
  };

  await page.goto(BASE);
  await page.getByLabel('Phone Number').waitFor();
  await audit('Sign-in');
  await focusRing('Sign-in');
  await signIn(page, { goto: false });
  const errorsBefore = consoleErrors.length;
  for (const [labelText, title] of PAGES) {
    await goToPage(page, labelText, title);
    await page.waitForTimeout(500);
    await audit(title);
    await focusRing(title);
  }
  const newErrors = consoleErrors.slice(errorsBefore);
  for (const e of newErrors) problems.push(`console error: ${e}`);
  if (problems.length) throw new AssertionError(`Accessibility problems:\n    - ${[...new Set(problems)].join('\n    - ')}`);
  log('one h1 per page, labelled inputs, visible focus, no console errors');
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
const results = [];

async function runJourney(browser, browserName, name, viewport, fn, options = {}) {
  const started = performance.now();
  const mobile = viewport.width < 768;
  const context = await browser.newContext({ viewport, acceptDownloads: true, isMobile: mobile, hasTouch: viewport.width < 1024, timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
  const blocked = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    blocked.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Expected noise: 401s while signed out / wrong credentials, and network errors in the offline journey.
    if (/status of 401/.test(text) || (options.offline && /ERR_INTERNET_DISCONNECTED|Failed to fetch|Error fetching/.test(text))) return;
    consoleErrors.push(text);
  });
  page.on('pageerror', err => pageErrors.push(err.message));
  const steps = [];
  const label = `${browserName}-${name}`.replace(/[^\w-]+/g, '_');
  let status = 'PASS';
  let error = '';
  try {
    await fn({ page, context, consoleErrors, label, log: s => steps.push(s), appsScript: options.appsScript });
    if (pageErrors.length) throw new AssertionError(`Uncaught page errors: ${pageErrors.join(' | ')}`);
    if (blocked.length) throw new AssertionError(`External requests attempted: ${blocked.join(', ')}`);
  } catch (err) {
    status = 'FAIL';
    error = err instanceof Error ? err.message : String(err);
    await page.screenshot({ path: path.join(artifactsDir, `${label}.png`), fullPage: true }).catch(() => undefined);
  } finally {
    await context.close();
  }
  const ms = Math.round(performance.now() - started);
  results.push({ browser: browserName, journey: name, viewport: `${viewport.width}x${viewport.height}`, status, ms, steps, error });
  console.log(`${status === 'PASS' ? 'PASS' : 'FAIL'}  ${browserName.padEnd(6)} ${name.padEnd(28)} ${`${viewport.width}x${viewport.height}`.padEnd(10)} ${(ms / 1000).toFixed(1)}s`);
  if (error) console.log(`      after: ${steps.join(' → ') || '(start)'}\n      ${error.split('\n').join('\n      ')}`);
}

async function main() {
  fs.rmSync(artifactsDir, { recursive: true, force: true });
  fs.mkdirSync(artifactsDir, { recursive: true });

  const buildStarted = performance.now();
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'housr-dashboard-e2e-'));
  await build({ root: dashboardDir, configFile: path.join(dashboardDir, 'vite.config.ts'), logLevel: 'warn', build: { outDir: distDir, emptyOutDir: true } });
  console.log(`Built dashboard to ${distDir} in ${((performance.now() - buildStarted) / 1000).toFixed(1)}s`);

  let apiPort = 0;
  const staticServer = createStaticServer(distDir, () => apiPort);
  const staticPort = await listen(staticServer);
  BASE = `http://127.0.0.1:${staticPort}`;

  const appsScript = createFakeAppsScript();
  const config = loadConfig({
    NODE_ENV: 'test',
    APPS_SCRIPT_URL: 'https://script.google.com/macros/s/e2e-fake-deployment/exec',
    APPS_SCRIPT_TOKEN: crypto.randomBytes(16).toString('hex'),
    AUTH_PHONE: PHONE,
    AUTH_PASSWORD_HASH: await hashPassword(PASSWORD),
    AUTH_SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    AUTH_TOTP_SECRET: TOTP_SECRET,
    FRONTEND_ORIGINS: BASE
  });
  if (config.problems.length) throw new Error(`Backend config problems: ${config.problems.join(', ')}`);
  const app = createApp(config, { fetchImpl: appsScript.fetchImpl, now: () => clock.now, requestLimit: 1_000_000, authAttemptLimit: 1_000_000 });
  const apiServer = http.createServer(app);
  apiPort = await listen(apiServer);
  console.log(`Dashboard ${BASE} → API 127.0.0.1:${apiPort} (fake Apps Script, test credentials), today (IST) ${TODAY}\n`);

  for (const { name, executablePath } of BROWSERS) {
    if (!fs.existsSync(executablePath)) {
      results.push({ browser: name, journey: '(all)', viewport: '-', status: 'SKIP', ms: 0, steps: [], error: `${executablePath} not found` });
      continue;
    }
    const browser = await chromium.launch({ executablePath, headless: !process.env.E2E_HEADED });
    console.log(`${name} ${browser.version()}`);
    try {
      await runJourney(browser, name, 'core journey', DESKTOP, coreJourney, { appsScript });
      if (process.env.E2E_ONLY_CORE) continue;
      await runJourney(browser, name, 'responsive (mobile)', MOBILE, ctx => responsiveJourney(ctx, MOBILE));
      await runJourney(browser, name, 'responsive (tablet)', TABLET, ctx => responsiveJourney(ctx, TABLET));
      await runJourney(browser, name, 'offline + recovery', DESKTOP, offlineJourney, { offline: true });
      await runJourney(browser, name, 'session expiry', DESKTOP, sessionJourney);
      await runJourney(browser, name, 'accessibility smoke', DESKTOP, accessibilityJourney);
    } finally {
      await browser.close();
    }
  }
  results.push({ browser: 'Safari', journey: '(all)', viewport: '-', status: 'SKIP', ms: 0, steps: [], error: 'Safari/WebKit is not available on Windows' });

  const outbound = [...new Set(appsScript.state.outbound)];
  apiServer.close();
  staticServer.close();
  fs.rmSync(distDir, { recursive: true, force: true });

  fs.writeFileSync(path.join(artifactsDir, 'results.json'), JSON.stringify({ today: TODAY, outbound, results }, null, 2));
  console.log('\nBackend outbound hosts (all stubbed):', outbound.join(', ') || 'none');
  const failed = results.filter(r => r.status === 'FAIL');
  const passed = results.filter(r => r.status === 'PASS');
  console.log(`\n${passed.length} passed, ${failed.length} failed, ${results.filter(r => r.status === 'SKIP').length} skipped`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
