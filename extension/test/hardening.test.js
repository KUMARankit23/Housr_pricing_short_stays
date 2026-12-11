// Hardening found during the 10 Dec 2026 comp-set pilot run.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');

const dates = { checkin: '2026-12-10', checkout: '2026-12-11' };
const LONG = '\n' + 'x'.repeat(250);

test('MakeMyTrip bot wall ("200-OK" and nothing else) is a block, not an empty page', () => {
  assert.equal(A.detectBlock('', '200-OK'), 'blocked');
  assert.equal(A.detectBlock('', '  200-OK \n'), 'blocked');
  assert.equal(A.detectBlock('', 'Loading...'), 'empty_page');
  assert.equal(A.detectBlock('Windchime 853', 'Windchime 853\n₹ 1,665' + LONG), null);
  // Words like these in house rules or amenities on a full hotel page are not a block page.
  const rules = 'Hotel Sky\nHouse rules\nPets are forbidden\nRoom service unavailable after 11 PM\n' + 'Room details and amenities. '.repeat(80);
  assert.equal(A.detectBlock('Hotel Sky', rules), null);
  assert.equal(A.detectBlock('Access Denied', rules), 'blocked', 'a block named in the title still counts');
  assert.equal(A.detectBlock('', 'Access Denied\nReference #18.2f' + LONG), 'blocked', 'a short error page still counts');
});

test('cooldown: a captcha or block pauses that site only; a save clears it', () => {
  let c = A.updateCooldowns({}, 'makemytrip', { ok: false, reason: 'blocked' }, 1000);
  assert.equal(c.makemytrip, 1000 + A.SITE_COOLDOWN_MINUTES * 60000);
  c = A.updateCooldowns(c, 'goibibo', { ok: false, reason: 'no_price' }, 2000);
  assert.equal(c.goibibo, undefined, 'an ordinary failure does not pause a site');
  c = A.updateCooldowns(c, 'makemytrip', { ok: true }, 3000);
  assert.equal(c.makemytrip, undefined);
});

test('expireRetries closes retries left over after the run window', () => {
  const start = Date.UTC(2026, 11, 10, 7, 30);   // Run now at 1 PM IST
  const w = A.makeRunWindow(start);
  const after = w.endMs + 15 * 60000;
  const items = { a: { status: 'retry', retryAt: after - 60000, at: after - 30 * 60000, reason: 'captcha' }, b: { status: 'ok' } };
  const out = A.expireRetries(items, after, w);
  assert.equal(out.a.status, 'failed'); assert.equal(out.a.reason, 'captcha (window closed)');
  assert.equal(out.b.status, 'ok');
  const T = start + 30 * 60000;
  const live = { a: { status: 'retry', retryAt: T + 60000, at: T - 60000 } };
  assert.equal(A.expireRetries(live, T, w), live, 'nothing to change inside the window');
});

test('MakeMyTrip redirect from hotel-details to the city listing = not bookable tonight', () => {
  const item = { site: 'makemytrip', property: 'Bloom Sector 3', city: 'Bangalore', url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1&city=CTBLR' };
  const frame = { title: 'Bangalore Hotels', url: 'https://www.makemytrip.com/hotels/hotel-listing/?city=CTBLR&checkin=12102026&checkout=12112026',
    text: 'Bangalore hotels\nSome Hotel\n₹ 7,407\n₹ 5,293\n+ ₹ 600 taxes & fees\nPer Night\nOther Hotel\nSold Out' + LONG };
  const c = A.buildCapture({ token: 'T', item, dates, frame, Parse });
  assert.equal(c.ok, true);
  assert.equal(c.payload.sold_out, 'YES');
  assert.equal(c.payload.final, null, 'never another hotel\'s price from the listing');
});

test('Goibibo search/home page instead of the hotel = wrong_page (retried), never sold out', () => {
  const item = { site: 'goibibo', property: 'X', city: 'Gurugram', url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1&mmtId=2' };
  const frame = { title: 'Goibibo', url: 'https://www.goibibo.com/hotels/', text: 'Book Hotels and Homestays\nSold Out\n' + LONG };
  const c = A.buildCapture({ token: 'T', item, dates, frame, Parse });
  assert.equal(c.ok, false); assert.equal(c.reason, 'wrong_page');
});

test('Goibibo "This Property is Sold Out" page (live 10 Dec) = sold out', () => {
  const item = { site: 'goibibo', property: 'Tranquil', city: 'Bangalore', url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1' };
  const frame = { title: 'Tranquil', url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1&checkin=20261210&checkout=20261211',
    text: 'Tranquil Serviced Apartments - HSR Layout\nThis Property is Sold Out on Goibibo from\n10 Dec - 11 Dec\n\nAvailable dates:\n12 Dec\n₹ 2,100\n+ ₹ 200 taxes & fees' + LONG };
  const c = A.buildCapture({ token: 'T', item, dates, frame, Parse });
  assert.equal(c.payload.sold_out, 'YES'); assert.equal(c.payload.final, null);
});

test('OTA: a stray "not available" (e.g. breakfast) with no room price is a failure, not sold out', () => {
  const item = { site: 'makemytrip', property: 'X', city: 'Pune', url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1' };
  const frame = { title: 'X', url: item.url, text: 'Hotel X\nBreakfast not available\nPrices loading' + LONG };
  const c = A.buildCapture({ token: 'T', item, dates, frame, Parse });
  assert.equal(c.ok, false); assert.equal(c.reason, 'no_price');
});

// Live Goibibo text, 10 Dec 2026: serviced apartments use "PROPERTY OPTIONS" / "SELECT APARTMENT".
const BLUO_GI = 'BluO Luxury Stay | Balcony, Tub, TT\nEntire Serviced Apartment\nUpto 3 Guests\nLuxury Studio Apartment\n2 Guests\n1 Apartment\n3,318\n+\n358 taxes & fees\nPer Night\nVIEW 2 PROPERTY OPTIONS\nUse GOPNB Code\nGet ₹ 626 off.\n1. Room Only\nOneCircle rewards eligible\nNon-Refundable\nView plan details & policies\n47 % off\n₹ 6,634\n3,318\n+ ₹ 358 taxes & fees\nPer Night\nSELECT APARTMENT\n2. Stay with Breakfast\nBreakfast included\nNon-Refundable\nView plan details & policies\n47 % off\n₹ 8,003\n4,002\n+ ₹ 432 taxes & fees\nPer Night\nSELECT APARTMENT\nAbout the Apartment\n';
const LODGERS_GI = 'The Lodgers LUXE Apartments @GolfCourse\n1 Queen Bed, 1 Mattress\nPlan Includes\nNon-Refundable\n₹ 2,625\n+ ₹ 125 taxes & fees\nView Property Details\nBook Now\nStay Options\nView plan details & policies\n49 % off\n₹ 5,000\n2,625\n+ ₹ 125 taxes & fees\nPer Night\nSELECT APARTMENT\nAbout the Apartment\n';

test('Goibibo apartment listing (BluO): price found, struck price kept, page counts as ready', () => {
  assert.ok(A.PRICE_READY_RX.test(BLUO_GI));
  const d = Parse.extractOffer(BLUO_GI, 'goibibo');
  assert.deepEqual([d.listed, d.after_discount, d.taxes, d.final], [6634, 3318, 358, 3676]);
  const c = A.buildCapture({ token: 'T', item: { site: 'goibibo', property: 'BluO', city: 'Gurugram', url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1' }, dates, frame: { title: 'BluO', url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1&checkin=20261210&checkout=20261211', text: BLUO_GI + LONG }, Parse });
  assert.equal(c.ok, true); assert.equal(c.payload.final, 3676);
});

test('Goibibo single-apartment layout (Lodgers): ₹2,625 + ₹125, struck ₹5,000', () => {
  const d = Parse.extractOffer(LODGERS_GI, 'goibibo');
  assert.deepEqual([d.listed, d.after_discount, d.taxes, d.final], [5000, 2625, 125, 2750]);
});

test('room-button wording is the same in the parser and the "price ready" check', () => {
  for (const w of ['SELECT ROOM', 'SELECT APARTMENT', 'SELECT VILLA', 'VIEW 2 PROPERTY OPTIONS', 'VIEW 6 ROOM OPTIONS', 'BOOK NOW', 'BOOK THIS NOW']) {
    assert.ok(new RegExp(Parse.ROOM_BUTTON_SRC, 'i').test(w), w);
    assert.ok(A.PRICE_READY_RX.test('1,000\n+ 120 taxes & fees\nPer Night\n' + w), w);
  }
  assert.ok(!new RegExp(Parse.ROOM_BUTTON_SRC, 'i').test('VIEW DETAILS'), 'similar-property cards stay ignored');
});

// More live Goibibo layouts, 10 Dec 2026 ~11:15 IST.
const GILL_GI = '151 sq.ft (14 sq.mt)\n1 Queen Bed\n1 Bathroom\nPlan Includes\nHeater, Mineral Water\nFree Cancellation before 10 Dec 11:59 AM\n₹ 2,443\n+ ₹ 268 taxes & fees\nView Room Details\nBook Now\n\nUse GOPNB Code\n\nGet ₹ 484 off.\n Beverages with a-la-carte selection\nFree Cancellation before 10 Dec 11:59 AM\nView plan details & policies\n33 % off\n₹ 3,511\n2,443\n+ ₹ 268 taxes & fees\n\nPer Night\n\nSELECT ROOM\nAmenities at Gill Comfort Inn Near Medanta\n';
const MOVEINN_GI = 'Entire 1-Bedroom Serviced Apartment\n1 Bedroom\nUpto 3 Guests\n\nStandard 1bhk apartment\n\n2 Guests\n\n1 Apartment\n\n4,521\n\n+\n\n214 taxes & fees\n\nPer Night\n\nVIEW 2 PROPERTY OPTIONS\nStay Options\n1. Stay Only\nOneCircle rewards eligible\nNon-Refundable\nView plan details & policies\n5 % off\n₹ 5,010\n4,521\n+ ₹ 214 taxes & fees\n\nPer Night\n\nSELECT APARTMENT\nPremium 1bhk apartment\n1. Stay Only\nNon-Refundable\nView plan details & policies\n5 % off\n₹ 5,410\n4,882\n+ ₹ 231 taxes & fees\n\nPer Night\n\nSELECT APARTMENT\nAbout the Apartment\n';
// Goibibo shows a "struck" price LOWER than the selling price here; it must not become the list price.
const BLOOMMED_GI = 'Deluxe Twin\n\n2 Guests\n\n|\n\n1 Room\n\n10,726\n\n+\n\n1,636 taxes & fees\n\nPer Night\n\nVIEW 6 ROOM OPTIONS\nRoom Options\n1. Room Only\nNon-Refundable\nView plan details & policies\n9 % off\n₹ 10,100\n10,726\n+ ₹ 1,636 taxes & fees\n\nPer Night\n\nSELECT ROOM\n2. Room with Breakfast\nNon-Refundable\nView plan details & policies\n9 % off\n₹ 10,770\n11,438\n+ ₹ 1,744 taxes & fees\n\nPer Night\n\nSELECT ROOM\n';

test('live Goibibo: Gill (Book Now header + SELECT ROOM) = ₹2,443 + ₹268, listed ₹3,511', () => {
  const d = Parse.extractOffer(GILL_GI, 'goibibo');
  assert.deepEqual([d.listed, d.after_discount, d.taxes, d.final], [3511, 2443, 268, 2711]);
});
test('live Goibibo: Move-Inn apartment (PROPERTY OPTIONS / SELECT APARTMENT) = ₹4,521 + ₹214', () => {
  assert.ok(A.PRICE_READY_RX.test(MOVEINN_GI));
  const d = Parse.extractOffer(MOVEINN_GI, 'goibibo');
  assert.deepEqual([d.listed, d.after_discount, d.taxes, d.final], [5010, 4521, 214, 4735]);
});
test('live Goibibo: struck price below the selling price is ignored (Bloom Medicity)', () => {
  const d = Parse.extractOffer(BLOOMMED_GI, 'goibibo');
  assert.deepEqual([d.listed, d.property_discount, d.after_discount, d.final], [10726, 0, 10726, 12362]);
});
