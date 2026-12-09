// Regressions found on live pages during the 1 PM run, 8 Dec 2026.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');
const dates = { checkin: '2026-12-08', checkout: '2026-12-09' };
const cap = (site, text) => A.buildCapture({ token: 'T', item: { site, property: 'P', city: 'C' }, dates, frame: { title: 't', text: text + 'x'.repeat(250) }, Parse });

test('"Not available for selected dates" + other-date prices => sold out, never another night\'s price', () => {
  const c = cap('makemytrip', 'LOGIN NOW\nYou Just Missed It\nNot available for selected dates on MakeMyTrip\n15 Dec - 16 Dec 26\n₹ 2,134\n+ ₹ 130 taxes & fees\nPrice Per Night\n13 Dec - 14 Dec 26\n₹ 2,590\n+ ₹ 130 taxes & fees\nPrice Per Night\n');
  assert.equal(c.ok, true); assert.equal(c.payload.sold_out, 'YES'); assert.equal(c.payload.final, null);
});
test('similar-property prices are ignored (no room button)', () => {
  const c = cap('makemytrip', 'Housr X\nSimilar Properties\nHOTEL TRIDENT\n₹ 1,474\n\n+ ₹ 170 taxes & fees\n\nPer Night\n\nVIEW DETAILS\n');
  assert.equal(c.ok, false); assert.equal(c.reason, 'no_price');
});
test('page still loading (promo price, no room list) is not saved and not "ready"', () => {
  const c = cap('goibibo', 'Housr Q City\nDaily deal ₹ 1,680\n715\n+ ₹ 94 taxes & fees\nRecommended for you\n');
  assert.equal(c.ok, false);
  assert.equal(A.PRICE_READY_RX.test('Daily deal ₹ 1,680\n715\n+ ₹ 94 taxes & fees\n'), false);
});
test('cheapest bookable room is chosen; "Book with ₹0" between price and button is fine', () => {
  const d = Parse.extractOffer('₹ 12,500\n\n₹ 11,038\n\n+₹ 2,025 Taxes & Fees Per Night\n\nBook with ₹0\n\nSELECT ROOM\n\n₹ 10,500\n\n₹ 9,272\n\n+₹ 1,701 Taxes & Fees Per Night\n\nBook with ₹0\n\nBOOK NOW\n', 'makemytrip');
  assert.equal(d.final, 10973); assert.equal(d.listed, 10500);
});
test('Goibibo Q City live layout: ₹1,576 + ₹198 = ₹1,774', () => {
  const d = Parse.extract('Deluxe Room City View\n1,576\n+\n198 taxes & fees\nPer Night\nVIEW 4 ROOM OPTIONS\n₹3,600\n₹1,576\n+ ₹198 taxes & fees\nPer Night\nSELECT ROOM\n', 'goibibo');
  assert.equal(d.final, 1774); assert.equal(d.listed, 3600);
});
test('MakeMyTrip Wakad live layout: ₹1,588 + ₹192 = ₹1,780, similar properties below ignored', () => {
  const d = Parse.extract('₹ 3,200Per Night:\n\n₹ 1,588\n+ ₹ 192 taxes & fees\nBOOK THIS NOW\nSimilar Properties\nHOTEL TRIDENT\n₹ 1,474\n\n+ ₹ 170 taxes & fees\n\nPer Night\n\nVIEW DETAILS\n', 'makemytrip');
  assert.equal(d.final, 1780);
});

test('Goibibo review page (your screenshot): ₹1,950 − ₹884 GOSMARTDEAL = ₹1,066 + ₹142 = ₹1,208', () => {
  const d = Parse.extractReview('Price Summary\nView Full Breakup\nBase Price\n(1 Room x 1 Night)\n₹1,950\nTotal Discount\n-₹884\nGOSMARTDEAL applied\nPrice after Discount\n₹1,066\nTaxes & Service Fees\n₹142\nTotal Amount to be paid\nIncludes taxes and fees\n₹1,208\nUnlock Lower Pricing: Log In Now.', 'goibibo');
  assert.deepEqual([d.listed, d.property_discount, d.after_discount, d.taxes, d.final, d.coupon_name], [1950, 884, 1066, 142, 1208, 'GOSMARTDEAL']);
});
test('Goibibo review page (live check): ₹1,725 − ₹530 STEALDEAL = ₹1,195 + ₹124 = ₹1,319', () => {
  const d = Parse.extractReview('Base Price\n(1 Room x 1 Night)\n₹1,725\nTotal Discount\n-₹530\nSTEALDEAL\napplied\nPrice after Discount\n₹1,195\nTaxes & Service Fees\n₹124\nTotal Amount to be paid\nIncludes taxes and fees\n₹1,319', 'goibibo');
  assert.deepEqual([d.listed, d.property_discount, d.after_discount, d.taxes, d.final, d.coupon_name], [1725, 530, 1195, 124, 1319, 'STEALDEAL']);
});
test('review page dates are what get checked (Goibibo uses MMDDYYYY there)', () => {
  assert.equal(A.verifyFinalUrlDates('https://www.goibibo.com/hotels/nhotel-booking/?checkin=12082026&checkout=12092026', dates, Parse.parseDates), null);
  assert.equal(A.verifyFinalUrlDates('https://www.goibibo.com/hotels/nhotel-booking/?checkin=01022027&checkout=01032027', dates, Parse.parseDates), 'date_mismatch');
});

test('Goibibo sold-out page ("This Property is Sold Out on Goibibo ... No Rooms Available") => sold out, no click', () => {
  const text = 'Housr 78 Madhapur Hitech City\nView Map\n4.3/5\nView Reviews\nThis Property is Sold Out on Goibibo from\n08 Dec - 09 Dec\nAvailable dates:\n10 Dec- 11 Dec\nfrom ₹1865\n11 Dec- 12 Dec\nfrom ₹2331\nRoom Options\nPrice\nNo Rooms Available\nAmenities\n';
  assert.equal(Parse.isNotAvailable(text, 'goibibo'), true);
  assert.equal(A.PRICE_READY_RX.test(text), true, 'no 25 s wait on sold-out pages');
  const c = cap('goibibo', text);
  assert.equal(c.ok, true); assert.equal(c.payload.sold_out, 'YES'); assert.equal(c.payload.final, null);
});
test('Goibibo sold-out page still yields the rating snapshot', () => {
  const r = Parse.extractReviews('Housr 78 Madhapur\n4.3/5\nView Reviews\nThis Property is Sold Out on Goibibo from\nPG\nPrem Gupta (Stayed 25 Nov, 2026)\n\nCouple Traveller\n\n3/5\nShower is not working\n', 'goibibo');
  assert.equal(r.rating, 4.3); assert.equal(r.reviews[0].author, 'Prem G.');
});

test('review payload: up to 10 reviews, each with a stable id and a parsed stay date', () => {
  const reviews = Array.from({ length: 12 }, (_, i) => ({ rating: 4, title: '', text: `Stay ${i}`, author: 'Gaurav T.', traveller: 'Couple', when: '26 Nov, 2026' }));
  const p = A.buildReviewPayload('T', { site: 'goibibo', property: 'Housr Wakad', city: 'Pune' }, { rating: 3.8, scale: 5, label: '', ratings_count: 401, reviews_count: 127, reviews }, Parse);
  const list = JSON.parse(p.reviews_json);
  assert.equal(list.length, 10);
  assert.equal(list[0].stay_date, '2026-11-26'); assert.equal(list[0].stay_precision, 'day');
  assert.equal(new Set(list.map((r) => r.id)).size, 10, 'different reviews -> different ids');
  const again = JSON.parse(A.buildReviewPayload('T', { site: 'goibibo', property: 'Housr Wakad', city: 'Pune' }, { rating: 3.8, reviews }, Parse).reviews_json);
  assert.deepEqual(again.map((r) => r.id), list.map((r) => r.id), 'same reviews on the next run -> same ids');
});
test('MakeMyTrip month-only stay dates are kept as month precision', () => {
  assert.deepEqual(Parse.stayDateOf('Dec 2026'), { date: '2026-12-01', precision: 'month' });
  assert.deepEqual(Parse.stayDateOf('garbage'), { date: '', precision: '' });
});

// Live Goibibo layout, Housr Q City, 9 Dec 2026: the cheapest room option on the hotel page,
// taxes included, never the coupon price from the booking page.
test('Goibibo Q City: cheapest room option wins (₹700 + ₹70 = ₹770), struck ₹1,500', () => {
  const text = `Housr Q City Near US Consulate
Daily Steal Deal

Deluxe Room City View

2 Guests

|

1 Room

Free Cancellation Till 09-Dec-2026 13:59

817

+

80 taxes & fees

Per Night

VIEW 3 ROOM OPTIONS

Use GOCBISEL Code
` +
    `1. Room Only | Free Cancellation
44 % off
₹ 1,600
817
+ ₹ 80 taxes & fees

Per Night

SELECT ROOM
` +
    `2. Non-refundable
₹ 1,500
700
+ ₹ 70 taxes & fees

Per Night

SELECT ROOM
` +
    `3. 2 meals - Breakfast and Dinner | Free Cancellation
44 % off
₹ 1,872
955
+ ₹ 94 taxes & fees

Per Night

SELECT ROOM
`;
  const o = Parse.extractOffer(text, 'goibibo');
  // live page today has only 817/955/1,062: the first option is the cheapest -> ₹897
  assert.equal(Parse.extractOffer(text.replace(/2\. Non-refundable[\s\S]*?SELECT ROOM\n/, ''), 'goibibo').final, 897);
  assert.deepEqual([o.listed, o.property_discount, o.after_discount, o.taxes, o.final], [1500, 800, 700, 70, 770]);
});
