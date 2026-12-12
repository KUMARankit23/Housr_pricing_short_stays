// Full simulation harness for background.js: fake Chrome APIs + fake clock + fake websites.
// Lets tests run whole days of scheduling in milliseconds. No network, no real browser.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = path.join(__dirname, '..');
const IST = 330 * 60000;
const istMs = (y, mo, d, h, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - IST;

const PAGES = {
  housr: 'Standard\nAccommodation Only\n₹1,100.00\nTotal for 1 Room\n•\n1 Night\n+ ₹55.00 Taxes & fees\nTotal for stay\n₹1,155.00\nincl. taxes & fees\nSelect Room\n' + 'x'.repeat(300),
  makemytrip: 'Hotels In Pune\nHousr Wakad\nLOGIN NOW\nDeluxe Room\n₹ 3,200Per Night:\n\n₹ 1,588\n+ ₹ 192 taxes & fees\nBOOK THIS NOW\nSimilar Properties\nHOTEL TRIDENT\n₹ 1,474\n+ ₹ 170 taxes & fees\n' + 'x'.repeat(300),
  goibibo: 'Housr Wakad\nFree Cancellation Till 01-Jan-2027 13:59\n\n1,762\n\n+\n\n232 taxes & fees\n\nPer Night\n\nVIEW 6 ROOM OPTIONS\n58 % off\n₹ 4,762\n1,762\n+ ₹ 232 taxes & fees\n\nPer Night\n\nSELECT ROOM\n' + 'x'.repeat(300),
  goibiboReview: 'Review your Booking\nHousr Wakad\nCheck In\nTue, 08 Dec, 2026\nPrice Summary\nBase Price\n(1 Room x 1 Night)\n₹1,725\nTotal Discount\n-₹530\nSTEALDEAL\napplied\nPrice after Discount\n₹1,195\nTaxes & Service Fees\n₹124\nTotal Amount to be paid\nIncludes taxes and fees\n₹1,319\n' + 'x'.repeat(300),
  captcha: 'Please verify you are a human. Press & Hold to confirm. ' + 'x'.repeat(300),
  blank: 'Loading...',
  soldout: 'Housr X\nSold Out\nNo rooms available for your dates\n' + 'x'.repeat(300)
};

const REVIEW_TEXT = {
  makemytrip: '\n3.5\nVery Good(765 ratings)\nAll Reviews\nUser Rating & Reviews\n3.0\n\nAverage Stay\n\nSampath Kumar\n\nRooms need cleaning\n\nTravel Month: Dec 2026\n\nHelpful\n\n5.0\n\nExcellent Stay\n\nKajal M.\nSolo\n\nSafe and comfortable\n\nTravel Month: Nov 2026\n',
  goibibo: '\ngoRating\n\n3.8/5\n\n274 Ratings\n\n127 Reviews\nGT\nGaurav Thakur (Stayed 26 Nov, 2026)\n\nCouple Traveller\n\n4/5\nNice stay\n'
};

function createSim({ start, properties, compSets = null, siteBehaviour = () => 'ok', sheet = {}, settings = { url: 'https://script.google.com/macros/s/X/exec', token: 'T' } } = {}) {
  let now = start;
  const timers = [];
  let timerSeq = 0;
  // Google stars are off unless a test turns them on (googleRatings: true).
  const store = { googleRatings: false, ...settings };
  const alarms = {};
  const listeners = {};
  const posts = [];
  const tabs = new Map();
  let tabSeq = 100;
  let windowsOpen = 1;
  const events = [];
  const sheetState = { failPropsTimes: 0, failPostTimes: 0, rejectPost: false, ...sheet };

  const addTimer = (fn, ms, repeat) => { const id = ++timerSeq; timers.push({ id, at: now + Math.max(0, ms || 0), fn, repeat: repeat ? ms : 0 }); return id; };
  const clearTimer = (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); };

  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(now); }
    static now() { return now; }
  }

  const ev = (name) => ({ addListener: (f) => { listeners[name] = f; }, removeListener: () => {} });
  const tabListeners = new Set();

  const pageFor = (url) => {
    const u = new URL(url);
    const site = /makemytrip/.test(u.hostname) ? 'makemytrip' : /goibibo/.test(u.hostname) ? 'goibibo' : /google/.test(u.hostname) ? 'google' : 'housr';
    const behaviour = siteBehaviour(site, u, now);
    events.push({ at: now, type: 'open', site, url, behaviour });
    if (site === 'google') {
      // Google Maps place page: the place named like the search, 4.1 stars, 120 reviews.
      if (behaviour === 'captcha') return { title: 'Sorry', text: 'Our systems have detected unusual traffic from your computer network. ' + 'x'.repeat(300), h1: '' };
      const name = behaviour === 'other' ? 'Housr 50 Sia Life' : u.searchParams.get('query');
      const place = { name, stars: '4.1 stars ', reviews: '120 reviews', address: 'Address: Main Rd, Pune 411057 ' };
      return { title: `${name} - Google Maps`, text: `${name}\n4.1\n(120)\nHotel\n` + 'x'.repeat(300), h1: name, place };
    }
    // OTA pages draw the hotel name in an h1 together with the prices.
    const h1 = site === 'housr' ? '' : 'Housr Wakad';
    if (behaviour === 'hang') return { hang: true };
    if (behaviour === 'captcha') return { text: PAGES.captcha, h1: '' };
    if (behaviour === 'blank') return { text: PAGES.blank, h1: '' };
    if (behaviour === 'soldout') return { text: PAGES.soldout, h1 };
    if (behaviour === 'reviews') return { text: PAGES[site] + (REVIEW_TEXT[site] || ''), h1 };
    if (behaviour === 'redirect-dates') { u.searchParams.set('checkin', '2027-01-01'); return { text: PAGES[site], h1, url: u.toString() }; }
    // Goibibo's "removed listing" page: generic title, no hotel name (also what its soft block looks like).
    if (behaviour === 'dead') return { title: 'Book Cheap Flights, Air Tickets, Hotels, Bus & Holiday Package at Goibibo', h1: '', text: 'HOTEL\nThis Property is Sold Out on Goibibo\nView Similar Properties\nLocation\nundefined\n' + 'x'.repeat(300) };
    if (behaviour === 'navigates') return { text: PAGES[site], h1, navigatesOnce: true };
    if (behaviour === 'error-page') return { text: '', errorPage: true };
    if (behaviour === 'late-price') { const shownAt = now + 9000; return { text: () => (now >= shownAt ? PAGES[site] : PAGES.blank), h1, shownAt }; }
    return { text: PAGES[site], h1 };
  };

  /** Run an injected function inside a fake page: real code, fake DOM, fake clock. */
  const runInPage = (func, args, page) => {
    const text = () => (typeof page.text === 'function' ? page.text() : page.text || '');
    const document = {
      get title() { return page.title || 'Page'; },
      querySelector: (sel) => {
        if (sel === 'h1') return { innerText: page.h1 || '' };
        const p = page.place;
        if (!p || !/role="main"/.test(sel)) return null;
        const el = (label) => ({ getAttribute: () => label });
        return { getAttribute: () => p.name, querySelector: (s) => /star/.test(s) ? el(p.stars) : /review/.test(s) ? el(p.reviews) : /Address/.test(s) ? el(p.address) : null };
      },
      get body() { return { innerText: text() }; },
      documentElement: {}
    };
    class MutationObserver { observe() {} disconnect() {} }
    const pageCtx = vm.createContext({ document, MutationObserver, Date: FakeDate, Promise, RegExp,
      setInterval: (fn, ms) => addTimer(fn, ms, true), clearInterval: clearTimer });
    const fn = vm.runInContext('(' + func.toString() + ')', pageCtx);
    events.push({ at: now, type: 'read' });
    return Promise.resolve(fn(...(args || []))).then((result) => { events.push({ at: now, type: 'read-done', state: result && result.state }); return result; });
  };

  const chrome = {
    storage: { local: {
      get: async (k) => { const r = {}; (Array.isArray(k) ? k : [k]).forEach((x) => { if (x in store) r[x] = JSON.parse(JSON.stringify(store[x])); }); return r; },
      set: async (o) => { for (const [k, v] of Object.entries(o)) store[k] = JSON.parse(JSON.stringify(v)); }
    } },
    alarms: {
      get: async (n) => alarms[n] ? { ...alarms[n] } : undefined,
      create: (n, o) => { alarms[n] = { name: n, scheduledTime: o.when != null ? o.when : now + o.periodInMinutes * 60000, periodInMinutes: o.periodInMinutes }; },
      clear: async (n) => { delete alarms[n]; return true; },
      onAlarm: ev('alarm')
    },
    runtime: { onInstalled: ev('installed'), onStartup: ev('startup'), onMessage: ev('message'), getPlatformInfo: async () => ({}) },
    tabs: {
      create: async ({ url }) => {
        if (!windowsOpen) throw new Error('No current window');
        const id = ++tabSeq; const page = pageFor(url);
        tabs.set(id, { id, url: page.url || url, status: page.hang ? 'loading' : 'complete', page });
        return { id, url };
      },
      get: async (id) => { const t = tabs.get(id); if (!t) throw new Error('No tab with id'); return { id, url: t.url, status: t.status }; },
      remove: async (id) => { if (!tabs.delete(id)) throw new Error('No tab with id'); },
      query: async () => [...tabs.values()].map((t) => ({ id: t.id })),
      onUpdated: { addListener: (f) => tabListeners.add(f), removeListener: (f) => tabListeners.delete(f) }
    },
    windows: {
      create: async ({ url }) => { windowsOpen = 1; const t = await chrome.tabs.create({ url }); events.push({ at: now, type: 'window-created' }); return { id: 1, tabs: [t] }; }
    },
    scripting: {
      executeScript: async ({ target, func, args }) => {
        const t = tabs.get(target.tabId); if (!t) throw new Error('No tab');
        if (func && func.name === 'clickCheapestRoom') {
          // Goibibo: clicking SELECT ROOM opens the booking review page in the same tab.
          const u = new URL(t.url);
          const behaviour = siteBehaviour('goibibo-review', u, now);
          if (behaviour === 'no-review') return [{ result: { clicked: true } }];
          const ist = new Date(now + 330 * 60000);
          const pad = (n) => String(n).padStart(2, '0');
          const ci = `${pad(ist.getUTCMonth() + 1)}${pad(ist.getUTCDate())}${ist.getUTCFullYear()}`;
          const next = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1));
          const co = `${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}${next.getUTCFullYear()}`;
          const dates = behaviour === 'review-wrong-dates' ? 'checkin=01022027&checkout=01032027' : `checkin=${ci}&checkout=${co}`;
          t.url = `https://www.goibibo.com/hotels/nhotel-booking/?${dates}&roomString=1-2-0`;
          t.page = { text: PAGES.goibiboReview };
          events.push({ at: now, type: 'review' });
          return [{ result: { clicked: true, total: 1994 } }];
        }
        if (func && func.name === 'readWhenReady') {
          // 'navigates': the page redirects while the first read waits (Chrome drops that script).
          if (t.page.navigatesOnce) { t.page.navigatesOnce = false; events.push({ at: now, type: 'navigated' }); throw new Error('Frame with ID 0 was removed.'); }
          if (t.page.errorPage) throw new Error('Cannot access contents of the page.');
          return [{ result: await runInPage(func, args, t.page) }];
        }
        const text = typeof t.page.text === 'function' ? t.page.text() : t.page.text || '';
        return [{ result: { title: t.page.title || 'Page', h1: t.page.h1 || '', text } }];
      }
    }
  };

  const fetchFn = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    if (method === 'GET') {
      if (sheetState.failPropsTimes > 0) { sheetState.failPropsTimes--; throw new Error('network down'); }
      if (new URL(url).searchParams.get('action') === 'pricing') {
        const q = new URL(url).searchParams;
        sheetState.pricingReads = (sheetState.pricingReads || 0) + 1;
        const rows = [...(sheet.ownPrices || []), ...posts.filter((p) => !p.action && p.property && p.site)]
          .filter((r) => r.checkin >= q.get('from_date') && r.checkin <= q.get('to_date'));
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: rows }) };
      }
      if (new URL(url).searchParams.get('action') === 'reviews') {
        sheetState.reviewReads = (sheetState.reviewReads || 0) + 1;
        const rows = [...(sheet.ratings || []), ...posts.filter((p) => p.action === 'saveReviews').map((p) => ({ property: p.property, site: p.site, rating: p.rating, updated_at: new Date(p.at).toISOString() }))];
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: rows }) };
      }
      if (new URL(url).searchParams.get('action') === 'compPricing') {
        const q = new URL(url).searchParams;
        sheetState.compPricingReads = (sheetState.compPricingReads || 0) + 1;
        if (sheetState.failCompPricing) return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'sheet busy' }) };
        const rows = [...(sheet.compPrices || []), ...posts.filter((p) => p.action === 'saveCompPrice')]
          .filter((r) => (!q.get('site') || r.site === q.get('site')) && r.checkin >= q.get('from_date') && r.checkin <= q.get('to_date'));
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: rows }) };
      }
      if (new URL(url).searchParams.get('action') === 'compSets') {
        sheetState.compSetReads = (sheetState.compSetReads || 0) + 1;
        if (!compSets) return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'no comp sets' }) };
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: compSets }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: properties }) };
    }
    if (sheetState.failPostTimes > 0) { sheetState.failPostTimes--; throw new Error('ECONNRESET'); }
    if (sheetState.postDownUntil && now < sheetState.postDownUntil) throw new Error('ECONNRESET');
    if (sheetState.rejectPost) return { ok: true, status: 200, text: async () => JSON.stringify({ ok: false, error: 'missing fields' }) };
    posts.push({ at: now, ...JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, action: 'appended' }) };
  };

  const ctx = {
    chrome, console: { error() {}, log() {}, warn() {} }, URL, URLSearchParams, AbortController, Promise, JSON, Math,
    Date: FakeDate, fetch: fetchFn,
    setTimeout: (fn, ms) => addTimer(fn, ms, false), clearTimeout: clearTimer,
    setInterval: (fn, ms) => addTimer(fn, ms, true), clearInterval: clearTimer,
    addEventListener() {}
  };
  ctx.self = ctx;
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f }));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(DIR, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });

  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

  /** Advance the fake clock to `until`, firing timers and Chrome alarms in order. */
  async function runUntil(until) {
    await flush();
    for (let guard = 0; guard < 200000; guard++) {
      const nextTimer = timers.reduce((a, t) => (!a || t.at < a.at ? t : a), null);
      const nextAlarm = Object.values(alarms).reduce((a, x) => (!a || x.scheduledTime < a.scheduledTime ? x : a), null);
      const tAt = nextTimer ? nextTimer.at : Infinity;
      const aAt = nextAlarm ? nextAlarm.scheduledTime : Infinity;
      const at = Math.min(tAt, aAt);
      if (at > until) { now = until; await flush(); return; }
      now = Math.max(now, at);
      if (tAt <= aAt) {
        if (nextTimer.repeat) nextTimer.at = now + nextTimer.repeat; else clearTimer(nextTimer.id);
        try { nextTimer.fn(); } catch (e) {}
      } else {
        const a = nextAlarm;
        if (a.periodInMinutes) a.scheduledTime = now + a.periodInMinutes * 60000; else delete alarms[a.name];
        if (listeners.alarm) listeners.alarm({ name: a.name, scheduledTime: at });
      }
      await flush();
    }
    throw new Error('simulation did not settle');
  }

  return {
    get now() { return now; }, store, alarms, posts, events, tabs, listeners, sheetState,
    setWindows: (n) => { windowsOpen = n; },
    runUntil,
    state: () => store.auto || {},
    send: (msg) => new Promise((resolve) => { listeners.message(msg, {}, resolve); }),
    /** Simulate Chrome killing and restarting the service worker: in-memory work dies, storage survives. */
    restartWorker: async () => {
      timers.length = 0;                       // everything the old worker was waiting on never resumes
      for (const k of Object.keys(listeners)) delete listeners[k];
      const fresh = { ...ctx };
      fresh.self = fresh;
      fresh.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), fresh, { filename: f }));
      vm.createContext(fresh);
      vm.runInContext(fs.readFileSync(path.join(DIR, 'background.js'), 'utf8'), fresh, { filename: 'background.js' });
      if (listeners.startup) await listeners.startup();
      await flush();
    },
    flush
  };
}

module.exports = { createSim, istMs, PAGES };
