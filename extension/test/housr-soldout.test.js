// Housr booking engine (letsbook.me) sold-out handling. Page text copied from the live
// Housr Wakad page on 10 Dec 2026 (sold out tonight, bookable on 13 Dec).
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');

const plan = (name, strike, price, tax, total, status) =>
  `${name}\nRoom only\nNon-refundable\nEXCLUSIVE OFFER\n17% Off\n₹${strike}\n₹${price}\nTotal for 1 Night\n+ ₹${tax} Taxes & fees\nTotal for stay ₹${total} incl. taxes & fees\n${status}\n1 Adult\nIncluded\nMax Occupancy: 2\nAvailability Calendar\n`;

const SOLD_OUT_NIGHT = 'Housr Wakad\nCheck In / Check Out\n10 Dec\n11 Dec\nRooms available from\n13 Dec\nUpdate your check-in to view available rooms.\nChange dates\nAvailable rooms\nStandard\nSelect Rate Plans\nNext available check-in:\n13 Dec\nChange your check-in date to book this room.\nView availability\n' +
  plan('Accommodation Only', '1,714.29', '1,414.29', '70.72', '1,485.01', 'Sold Out') +
  plan('Accommodation with Breakfast', '1,857.14', '1,557.14', '77.86', '1,635.00', 'Sold Out') +
  'Suite\n' + plan('Suite Accommodation Only', '3,400.00', '3,100.00', '155.00', '3,255.00', 'Sold Out');

const OPEN_NIGHT = 'Housr Wakad\nDeal recommended by AI\nStandard\nAccommodation Only\n20% off\nCode Housr 20%\nApply code\n1 Room Included\n1 Adult\nEXCLUSIVE OFFER\n17% Off\n₹1,714.29\n₹1,414.29\nTotal for 1 Room\n•\n1 Night\n+ ₹70.72 Taxes & fees\nTotal for stay ₹1,485.01 incl. taxes & fees\nSelect Room\nAvailable rooms\n' +
  plan('Accommodation Only', '1,714.29', '1,414.29', '70.72', '1,485.01', 'Select Room') +
  plan('Accommodation with Breakfast', '1,857.14', '1,557.14', '77.86', '1,635.00', 'Select Room') +
  'Suite\n' + plan('Suite Accommodation Only', '3,400.00', '3,100.00', '155.00', '3,255.00', 'Sold Out');

const dates = { checkin: '2026-12-10', checkout: '2026-12-11' };
const cap = (text) => A.buildCapture({ token: 'T', item: { site: 'housr', property: 'Housr Wakad', city: 'Pune' }, dates, frame: { title: 'Housr Wakad', text: text + 'x'.repeat(250) }, Parse });

test('every plan marked Sold Out => night is sold out, no price saved', () => {
  const offers = Parse.housrOffers(SOLD_OUT_NIGHT);
  assert.equal(offers.length, 3);
  assert.ok(offers.every((o) => o.soldOut));
  assert.equal(Parse.extractOffer(SOLD_OUT_NIGHT, 'housr'), null);
  assert.equal(Parse.isNotAvailable(SOLD_OUT_NIGHT, 'housr'), true);
  const c = cap(SOLD_OUT_NIGHT);
  assert.equal(c.ok, true);
  assert.equal(c.payload.sold_out, 'YES');
  assert.equal(c.payload.final, null);
  assert.equal(c.payload.after_discount, null);
});

test('bookable night: cheapest open plan, struck price kept as listed', () => {
  const c = cap(OPEN_NIGHT);
  assert.equal(c.ok, true);
  assert.equal(c.payload.sold_out, 'NO');
  assert.deepEqual([c.payload.listed, c.payload.property_discount, c.payload.after_discount, c.payload.taxes, c.payload.final], [1714.29, 300, 1414.29, 70.72, 1485.01]);
});

test('only the Suite sold out: Standard price saved, night not marked sold out', () => {
  assert.equal(Parse.isNotAvailable(OPEN_NIGHT, 'housr'), false);
  assert.equal(cap(OPEN_NIGHT).payload.sold_out, 'NO');
});

test('cheapest plan sold out, dearer plan open: the open (dearer) plan is the price', () => {
  const text = plan('Accommodation Only', '1,714.29', '1,414.29', '70.72', '1,485.01', 'Sold Out') + plan('Accommodation with Breakfast', '1,857.14', '1,557.14', '77.86', '1,635.00', 'Select Room');
  const c = cap(text);
  assert.equal(c.payload.sold_out, 'NO');
  assert.equal(c.payload.final, 1635);
});

test('"Rooms available from" with no plan blocks => sold out', () => {
  const c = cap('Housr Wakad\nRooms available from\n13 Dec\nUpdate your check-in to view available rooms.\n');
  assert.equal(c.ok, true);
  assert.equal(c.payload.sold_out, 'YES');
});

test('totals that do not add up are rejected, not saved', () => {
  const bad = '₹1,414.29\nTotal for 1 Night\n+ ₹70.72 Taxes & fees\nTotal for stay ₹9,999.00 incl. taxes & fees\nSelect Room\n';
  assert.equal(Parse.housrOffers(bad).length, 0);
  const c = cap(bad);
  assert.equal(c.ok, false);
});

test('page with no plans and no sold-out marker is a failure (retry), never a sold out', () => {
  const c = cap('Housr Wakad\nLoading rates...\nSold Out stickers on the gallery\n');
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'no_price');
});

test('older one-line layout still parses', () => {
  const d = Parse.extractOffer('Accommodation Only\n₹1,100.00\nTotal for 1 Room\n•\n1 Night\n+ ₹55.00 Taxes & fees\nTotal for stay\n₹1,155.00\nincl. taxes\nSelect Room\n', 'housr');
  assert.equal(d.final, 1155);
  assert.equal(d.listed, 1100);
});

test('live 10 Dec 2026: all 22 Housr pages classified correctly (6 sold out, 16 priced)', () => {
  const { LIVE, EXPECTED_SOLD } = require('./fixtures/letsbook-2026-12-10.js');
  assert.equal(LIVE.length, 22);
  for (const L of LIVE) {
    const c = A.buildCapture({ token: 'T', item: { site: 'housr', property: L.name, city: '' }, dates, frame: { title: L.name, text: L.name + '\n' + L.text + 'x'.repeat(250) }, Parse });
    assert.equal(c.ok, true, L.name);
    assert.equal(c.payload.sold_out, EXPECTED_SOLD.has(L.name) ? 'YES' : 'NO', L.name);
    if (c.payload.sold_out === 'NO') {
      assert.ok(c.payload.final > c.payload.after_discount, L.name);
      assert.ok(Math.abs(c.payload.after_discount + c.payload.taxes - c.payload.final) <= 2, L.name);
      assert.ok(c.payload.listed >= c.payload.after_discount, L.name);
    } else assert.equal(c.payload.final, null, L.name);
  }
});

// Second letsbook layout, copied from the live page (43 DLF Gachibowli, 10 Dec 2026 ~15:20).
// The amount shown INCLUDES taxes and there is no struck price.
const inclPlan = (amount, tax, status, unit = ['Total for 1 Night']) =>
  [`₹${amount}`, ...unit, `₹${tax} Taxes & fees included`, status].join('\n');
const AI_BOX = inclPlan('1,785.00', '85.00', 'Select Room', ['Total for 1 Room', '•', '1 Night']);
const ONLY = inclPlan('1,785.00', '85.00', 'Select Room');
const BREAKFAST = inclPlan('1,890.00', '90.00', 'Select Room');
const INCL_PAGE = [
  'Show Available', 'Best Deal recommended by AI', 'Smart pick for your travel dates 1 Room • 1 Adult', 'Standard',
  'Max Adults:', '2', 'Accommodation Only', 'Room only', 'Non-refundable', '20% off', 'Code Housr 20%', 'Apply code',
  '1 Room Included', '1 Adult', AI_BOX,
  'Available rooms', 'Standard', 'Select Rate Plans', 'Only 1 rooms left',
  'Accommodation Only', 'Room only', 'Non-refundable', '20% off', 'Code Housr 20%', 'Apply code', ONLY,
  '1 Adult', 'Included', 'Lowest price on 11 Dec',
  'Accommodation with Breakfast', 'Room only', 'Non-refundable', '20% off', 'Code Housr 20%', 'Apply code', BREAKFAST,
  '1 Adult', 'Included', 'Lowest price on 11 Dec', 'View all rates', ''
].join('\n');
const soldOut = (block) => block.replace('Select Room', 'Sold Out');

test('letsbook "taxes included" layout: final is the shown amount, pre-tax = final - taxes', () => {
  assert.deepEqual(Parse.extractOffer(INCL_PAGE, 'housr'), { listed: 1700, property_discount: null, after_discount: 1700, taxes: 85, final: 1785 });
  // Benson, same layout, paise amounts.
  const benson = inclPlan('4,828.96', '229.96', 'Select Room') + '\n';
  assert.deepEqual(Parse.extractOffer(benson, 'housr'), { listed: 4599, property_discount: null, after_discount: 4599, taxes: 229.96, final: 4828.96 });
  assert.ok(A.PRICE_READY_RX.test(INCL_PAGE), 'the page counts as ready');
  assert.ok(A.PRICE_READY_RX.test(benson));
});

test('letsbook "taxes included" layout: sold-out plans never count; mixed with the old layout the cheapest open plan wins', () => {
  const allSold = INCL_PAGE.split('Select Room').join('Sold Out');
  assert.equal(Parse.extractOffer(allSold, 'housr'), null);
  const onlyBreakfast = INCL_PAGE.replace(AI_BOX, soldOut(AI_BOX)).replace(ONLY, soldOut(ONLY));
  assert.equal(Parse.extractOffer(onlyBreakfast, 'housr').final, 1890);
  const cheaperOld = INCL_PAGE + plan('Suite', '3,400.00', '3,100.00', '155.00', '3,255.00', 'Select Room') + plan('Studio', '1,200.00', '1,000.00', '50.00', '1,050.00', 'Select Room');
  assert.equal(Parse.extractOffer(cheaperOld, 'housr').final, 1050, 'old-layout plan cheaper');
  assert.equal(Parse.extractOffer(INCL_PAGE + plan('Suite', '3,400.00', '3,100.00', '155.00', '3,255.00', 'Select Room'), 'housr').final, 1785);
  // The old layout is never read as the new one (its "incl. taxes & fees" is not "Taxes & fees included").
  assert.equal(Parse.housrOffers(plan('Std', '1,714.29', '1,414.29', '70.72', '1,485.01', 'Select Room')).length, 1);
  // Garbage guards: taxes larger than the room price; a pre-tax amount under ₹100.
  assert.equal(Parse.extractOffer(inclPlan('500', '300', 'Select Room'), 'housr'), null);
  assert.equal(Parse.extractOffer(inclPlan('150', '60', 'Select Room'), 'housr'), null);
});

// Live 11 Dec 2026 14:50, HSR-1 for tonight: every plan "Sold Out", "Rooms available from 12 Dec",
// and the first plan's price labelled "Lowest price on 12 Dec" (tomorrow's price, not tonight's).
const HSR1_SOLD_OUT = "HSR-1\nRooms :\nShow Available\nShowing\n3\nof\n3\nOffers\n\nClear All\nRooms available from\n12 Dec\nUpdate your check-in to view available rooms.\nChange dates\nAvailable rooms\nStandard\nMax Adults:\n2\nTop Amenities\nAir Conditioner\nBathroom\nTV\nView Room Details\nNext available check-in:\n12 Dec\nChange your check-in date to book this room.\nView availability\nFilling Fast\nBest seller\nAccommodation Only\n1 Adult Included\nRoom only\nNon-refundable\nRate Details\nLowest price on 12 Dec\n₹1,785.00\nTotal for 1 Night\n₹85.00 Taxes & fees included\nSold Out\nAccommodation with Breakfast\n1 Adult Included\nRoom only\nNon-refundable\nRate Details\nAvailability Calendar\n₹1,890.00\nTotal for 1 Night\n₹90.00 Taxes & fees included\nSold Out\nAccommodation with Breakfast and Dinner\n1 Adult Included\nMax Occupancy: 2\nRoom only\nNon-refundable\nRate Details\nAvailability Calendar\n₹2,100.00\nTotal for 1 Night\n₹100.00 Taxes & fees included\nSold Out\n41% OFF\nRate Check\n";

test('live 11 Dec 2026 HSR-1: sold out tonight; a half-loaded page (no Sold Out / Select Room yet) is retried, never a price', () => {
  const c = (text) => A.buildCapture({ token: 'T', item: { site: 'housr', property: 'HSR-1', city: 'Bangalore' }, dates: { checkin: '2026-12-11', checkout: '2026-12-12' }, frame: { title: 'HSR-1', text }, Parse });
  const sold = c(HSR1_SOLD_OUT);
  assert.equal(sold.ok, true); assert.equal(sold.payload.sold_out, 'YES'); assert.equal(sold.payload.final, null);
  // The plan buttons load after the prices: read too early, no plan says Sold Out OR Select Room.
  const half = c(HSR1_SOLD_OUT.replace(/\nSold Out/g, ''));
  assert.deepEqual(half, { ok: false, reason: 'no_price' });
  assert.ok(Parse.housrOffers(HSR1_SOLD_OUT.replace(/\nSold Out/g, '')).every((o) => !o.open && !o.soldOut));
  const open = c(HSR1_SOLD_OUT.replace(/\nSold Out/g, '\nSelect Room'));
  assert.equal(open.payload.sold_out, 'NO'); assert.equal(open.payload.final, 1785);
});
