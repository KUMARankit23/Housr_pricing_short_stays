// Stress tests: the parser must never throw, never hang, and never return a price that does not add up.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');

// Deterministic pseudo-random generator so a failure can be reproduced.
let seed = 20261210;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const TOKENS = ['₹', '₹ ', 'Rs.', '+', '+ ₹', ' taxes & fees', ' Taxes & Fees', '\n', '\n\n', 'Per Night', 'Per Night:', 'SELECT ROOM', 'SELECT APARTMENT', 'BOOK NOW', 'BOOK THIS NOW',
  'VIEW 3 ROOM OPTIONS', 'VIEW 2 PROPERTY OPTIONS', 'VIEW DETAILS', 'Sold Out', 'Select Room', 'Total for 1 Night', 'Total for 1 Room', 'Total for stay ', ' incl. taxes & fees',
  'You Just Missed It', 'This Property is Sold Out', 'No rooms available', 'Rooms available from 12 Dec', 'Breakfast not available', '% off', 'Similar Properties', 'Login or Create Account'];
const num = () => pick(['0', '1', '99', '100', '950', '1,100.00', '2,443', '10,726', '99,99,999', '1,234.5', '12', '-5', '3.', ',']);
const page = (n) => { let s = ''; for (let i = 0; i < n; i++) s += rnd() < 0.45 ? num() : pick(TOKENS); return s; };

const consistent = (d, site) => {
  if (!d) return;
  for (const k of ['after_discount', 'taxes', 'final']) assert.equal(typeof d[k], 'number', `${site} ${k}`);
  assert.ok(d.after_discount >= 100, `${site} price ${d.after_discount}`);
  assert.ok(d.taxes >= 0 && d.taxes <= d.after_discount, `${site} taxes ${d.taxes}`);
  assert.ok(Math.abs(d.after_discount + d.taxes - d.final) <= 2, `${site} total does not add up`);
  if (d.listed != null) assert.ok(d.listed >= d.after_discount, `${site} listed below price`);
};

test('5,000 random pages per site: no exception, every price returned adds up', () => {
  const dates = { checkin: '2026-12-10', checkout: '2026-12-11' };
  for (let i = 0; i < 5000; i++) {
    const text = page(20 + Math.floor(rnd() * 120));
    for (const site of ['housr', 'makemytrip', 'goibibo']) {
      consistent(Parse.extractOffer(text, site), site);
      Parse.isNotAvailable(text, site);
      const c = A.buildCapture({ token: 'T', item: { site, property: 'P', city: 'C', url: 'https://x/hotel-details/' }, dates, frame: { title: 'P', url: 'https://x', text }, Parse });
      if (c.ok && c.payload.sold_out === 'YES') assert.equal(c.payload.final, null, 'sold out never carries a price');
      if (c.ok && c.payload.sold_out === 'NO') assert.ok(c.payload.final > 0);
    }
  }
});

test('huge pages (2 MB, many offers) parse fast: no catastrophic backtracking', () => {
  const offer = '₹ 4,050\n2,553\n+ ₹ 603 taxes & fees\n\nPer Night\n\nSELECT ROOM\n';
  const housr = '₹1,714.29\n₹1,414.29\nTotal for 1 Night\n+ ₹70.72 Taxes & fees\nTotal for stay ₹1,485.01 incl. taxes & fees\nSelect Room\n';
  const junk = '₹ ₹ ₹ + + taxes & fees taxes Total for Total for stay '.repeat(20000);
  for (const [site, text] of [['goibibo', offer.repeat(20000)], ['makemytrip', junk], ['housr', housr.repeat(15000)], ['housr', junk], ['goibibo', '1'.repeat(2_000_000)]]) {
    const t0 = Date.now();
    Parse.extractOffer(text, site); Parse.isNotAvailable(text, site); A.PRICE_READY_RX.test(text); A.detectBlock('', text);
    const ms = Date.now() - t0;
    assert.ok(ms < 3000, `${site} took ${ms} ms on ${text.length} chars`);
  }
});

test('non-string and empty inputs never throw', () => {
  for (const v of [undefined, null, '', 0, 123, {}, [], '₹', '+', 'taxes & fees']) {
    for (const site of ['housr', 'makemytrip', 'goibibo', 'unknown']) {
      assert.doesNotThrow(() => { Parse.extractOffer(v, site); Parse.isNotAvailable(v, site); Parse.housrOffers(v); });
    }
    assert.doesNotThrow(() => A.detectBlock(v, v));
  }
});
