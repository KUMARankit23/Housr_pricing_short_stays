// The page must be the hotel we asked for. Live text, 10-12 Dec 2026.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../auto_core.js');
const Parse = require('../parse.js');
const dates = { checkin: '2026-12-12', checkout: '2026-12-13' };
const comp = (name, site = 'goibibo') => ({ kind: 'comp', comp_id: 'X', comp_set_id: 'S', competitor: name, property: name, city: 'Gurugram', site, url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1' });
const cap = (item, frame) => A.buildCapture({ token: 'T', item, dates, frame: { url: 'https://www.goibibo.com/hotels/hotel-details/?giHotelId=1&checkin=20261212&checkout=20261213', ...frame }, Parse });

// Dead Goibibo listing (Saltstayz Express / One Tree Arjun Marg): no name anywhere.
const DEAD = 'AREA, LANDMARK OR PROPERTY NAME\nCHECKIN\nCHECKOUT\nGUEST & ROOMS\nUpdate Search\nView Map\nHOTEL\nThis Property is Sold Out on Goibibo from\n12 Dec - 13 Dec\nView Similar Properties\nProperty Policies\nLocation\nRoom Type\nRoom Options\nPrice\nNo Rooms Available\nProperty Policies\nCheck-in Time:\nCheck-out Time:\nLocation\nundefined\nSHOW ALL NEARBY PLACES\n' + 'x'.repeat(300);
// Real sold-out Goibibo page (The Atara): name in title and h1.
const ATARA = 'The Atara Near Golf Course Road\nDLF Phase 1, Gurgaon\nThis Property is Sold Out on Goibibo from\n12 Dec - 13 Dec\nView Similar Properties\n' + 'x'.repeat(300);
const GENERIC = 'Book Cheap Flights, Air Tickets, Hotels, Bus & Holiday Package at Goibibo';

test('dead Goibibo listing is "listing_unavailable", never sold out', () => {
  for (const name of ['Saltstayz Express - Golf Course Road & DLF Phase-1', 'One Tree Stays - Arjun Marg']) {
    const c = cap(comp(name), { title: GENERIC, h1: '', text: DEAD });
    assert.deepEqual(c, { ok: false, reason: 'listing_unavailable' }, name);
  }
});

test('real sold-out page with the hotel name is still recorded as sold out', () => {
  const c = cap(comp('The Atara Near Golf Course Road'), { title: 'The Atara Near Golf Course Road', h1: 'The Atara Near Golf Course Road', text: ATARA });
  assert.equal(c.ok, true); assert.equal(c.payload.sold_out, 'YES'); assert.equal(c.payload.final, null);
});

test('a link that opens a different hotel is "wrong_hotel" and is not retried', () => {
  const t = 'Bloom Hotel - Medicity Gurugram\n10,726\n+ 1,636 taxes & fees\nPer Night\nSELECT ROOM\n' + 'x'.repeat(300);
  const c = cap(comp('Windchime 853'), { title: 'Bloom Hotel - Medicity Gurugram', h1: 'Bloom Hotel - Medicity Gurugram', text: t });
  assert.deepEqual(c, { ok: false, reason: 'wrong_hotel' });
  assert.ok(A.NO_RETRY_REASONS.includes('wrong_hotel'));
});

test('sheet names match the names the sites showed (renames and reorders included)', () => {
  const pairs = [ // [competitor in sheet, h1 seen on the site]
    ['Orsom Stays Sassy - Sector 42', 'Orsom Sassy Jacuzzi Stays Sector 42'],
    ['BluO Luxury Stay - Medicity', 'BluO Luxury Stay | Balcony, Tub, TT'],
    ['Saltstayz Residences Sector 45', 'Saltstayz Premier Near Sector 44 Corporate Hub'],
    ['One Tree Stays - Arjun Marg', 'Solace Roots - Arjun Marg'],
    ['Northway Hotel', 'Hotel Northway'],
    ['Vivid Boutique Hotel, Medanta', 'Vivid Boutique By Aliste Hotels, Medanta, Gurugram'],
    ['Bloom Hotel - Medicity', 'Bloom Hotel - Medicity Gurugram'],
    ['Gill Comfort Inn Near Medanta', 'Gill Comfort Inn Near Medanta'],
    ['Bed & Oats Luxe Stay @GolfCourse', 'Bed n Oats Luxe Studios'],
    ['The Lodgers LUXE Apartments @GolfCourse', 'The Lodgers LUXE Apartments @GolfCourse'],
    ['Limewood Stay Premier - Golf Course Road, Sec 42', 'Limewood Stay Premier - Golf Course Road, Sector 42'],
    ['Bloom - Golf Course Road', 'Bloom - Golf Course Road'],
    ['Hotel Tavisha Villa Golf Course Road', 'Hotel Tavisha Villa Golf Course Road'],
    ['Essentia Premier Hotel Pune Wakad', 'Essentia Premier Hotel Pune Wakad'],
    ['Hotel Silver Cle Hitech City', 'Hotel Silver Cle Hitech City'],
    ['Move-Inn OBS Serviced Apartments Koramangala', 'Move-Inn OBS Serviced Apartments Koramangala'],
    ['Stayhomestays Grande', 'Stayhomestays Grande'],
    ['Windchime 853', 'Windchime 853'],
    ['Bloom Hotel HSR Club', 'Bloom Hotel HSR Club'],
    ['Hotel 91 City Centre', 'Hotel 91 Huda City Centre'],
  ];
  for (const [sheet, site] of pairs) assert.ok(A.pageShowsHotel(sheet, { title: site, h1: site, text: '' }), `${sheet} vs ${site}`);
  for (const [sheet, other] of [['Windchime 853', 'Gill Comfort Inn Near Medanta'], ['Hotel SVA', 'Hotel Northway'], ['Regenta Inn Gurugram', 'Lemon Tree Premier City Center']])
    assert.ok(!A.pageShowsHotel(sheet, { title: other, h1: other, text: '' }), `${sheet} must not match ${other}`);
});

test('single digits and city words never count as a match', () => {
  assert.deepEqual(A.nameTokens('Saltstayz Express - Golf Course Road & DLF Phase-1'), ['saltstayz', 'dlf']);
  assert.deepEqual(A.nameTokens('Hotel 91 City Centre'), ['91']);
  assert.deepEqual(A.nameTokens('Hotel Gurugram City Centre'), []); // nothing distinctive: check skipped
});

test('MakeMyTrip hotel page with its own title is never called a dead listing', () => {
  assert.equal(A.isDeadListing('makemytrip', { title: 'Essentia Premier Hotel Pune Wakad | Hotel Details Page | MakeMyTrip.com', h1: '' }), false);
  assert.equal(A.isDeadListing('goibibo', { title: GENERIC, h1: 'The Atara Near Golf Course Road' }), false);
  assert.equal(A.isDeadListing('housr', { title: '', h1: '' }), false);
});
