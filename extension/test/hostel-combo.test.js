// MakeMyTrip hostels sell bed "combos" (live 14 Dec 2026, Loop by Zolo Baani Square, 2 adults).
// The page has no room button the parser knew ("VIEW THIS COMBO" / "SELECT COMBO"), so the
// collector waited 25 s and saved nothing ("no_price") on both Loop by Zolo competitors.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');

// Trimmed from the live page text: headline offer, then the combo list (price BEFORE the struck
// price there), then per-bed prices without taxes, then a similar property.
const ZOLO = [
  'Loop by Zolo Baani Square, Gurugram', 'Login and save upto ₹62 plus extra with coupons',
  '2 Beds Combo', '', '₹ 2,304', '', '₹ 987', '+ ₹ 118 taxes & fees', '', 'Per Night for 2 Adults', '',
  'VIEW THIS COMBO', 'VIEW OTHER OPTIONS', '4.8', 'Excellent(390 ratings)',
  'Room combinations fitting 2 Guests', 'Cheapest Combo', '2 Beds Combo', '', '₹ 987', '₹ 2,304', '',
  '+ ₹ 118 taxes & fees per night', '', 'SELECT COMBO', '',
  'Central Bank Rupay Select Debit Card Offer - Get INR 298 Off! SELECT TO AVAIL',
  '2 Beds Combo | Breakfast', '', '₹ 1,159', '₹ 2,882', '', '+ ₹ 148 taxes & fees per night', '', 'SELECT COMBO', '',
  'Bed Only', 'Select No. Of Beds', 'Starting at', '₹ 1,152', '₹ 494', 'ADD',
  'Similar Properties', 'HOTEL X', '₹ 640', '', '+ ₹ 70 taxes & fees', '', 'Per Night', '', 'VIEW DETAILS'
].join('\n');

test('hostel combo page: cheapest combo ₹987 + ₹118 = ₹1,105, struck ₹2,304', () => {
  const o = Parse.extractOffer(ZOLO, 'makemytrip');
  assert.deepEqual(o, { listed: 2304, property_discount: 1317, after_discount: 987, taxes: 118, final: 1105 });
});

test('combo rows alone (price before struck price) read the right way round', () => {
  const o = Parse.extractOffer('2 Beds Combo\n₹ 987\n₹ 2,304\n\n+ ₹ 118 taxes & fees per night\n\nSELECT COMBO\n', 'makemytrip');
  assert.equal(o.after_discount, 987); assert.equal(o.listed, 2304); assert.equal(o.final, 1105);
});

test('the combo page counts as ready (no 25 s wait) and the buttons stay in sync', () => {
  assert.ok(A.PRICE_READY_RX.test(ZOLO));
  for (const w of ['SELECT COMBO', 'VIEW THIS COMBO']) {
    assert.ok(new RegExp(Parse.ROOM_BUTTON_SRC, 'i').test(w), w);
    assert.ok(A.PRICE_READY_RX.test('1,000\n+ 120 taxes & fees\nPer Night\n' + w), w);
  }
  assert.ok(!new RegExp(Parse.ROOM_BUTTON_SRC, 'i').test('SELECT TO AVAIL'), 'card offers are not room buttons');
});

test('a normal room row (struck price first) is never swapped', () => {
  const o = Parse.extractOffer('₹ 3,200\n\n₹ 1,588\n\n+₹ 192 Taxes & Fees Per Night\n\nBOOK NOW\n', 'makemytrip');
  assert.equal(o.listed, 3200); assert.equal(o.after_discount, 1588);
});

test('the whole capture saves a price, not no_price', () => {
  const c = A.buildCapture({ token: 'T', item: { site: 'makemytrip', property: 'P', city: 'C' }, dates: { checkin: '2026-12-14', checkout: '2026-12-15' }, frame: { title: 'Loop by Zolo', text: ZOLO + 'x'.repeat(250) }, Parse });
  assert.equal(c.ok, true); assert.equal(c.payload.final, 1105); assert.equal(c.payload.sold_out, 'NO');
});
