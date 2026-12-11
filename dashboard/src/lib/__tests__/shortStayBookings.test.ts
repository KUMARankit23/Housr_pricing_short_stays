import { describe, expect, it } from 'vitest';
import { bookingFor, num, parseCsv, parseShortStaySheets, propertyKey } from '../shortStayBookings';
import { TRACKED_PROPERTIES } from '../portfolio';

// Rows copied from the real "SS Pricing & Availability" sheet (10–12 Dec 2026 only).
const BOOKED = [
  'Property Name,City,Total,,10.Dec,,11.Dec,,12.Dec,',
  ',ARR,Nights,Revenue,Nights,Revenue,Nights,Revenue,Nights,Revenue',
  'Gurgaon,"1,510.11","1,692","25,55,111",124,"1,77,436",102,"1,60,812",80,"1,26,360"',
  'Vizag,"1,744.07",445,"7,76,111",32,"53,541",23,"35,873",10,"14,950"',
  'Housr Malibu Town,Gurugram,66,"95,579",6,"7,376",4,"5,685",1,"1,680"',
  'Housr Wakad,Pune,636,"10,54,283",32,"54,349",45,"78,886",55,"96,603"',
  'Housr HSR 1,Bangalore,258,"3,37,422",27,"28,455",25,"33,783",12,"15,216"',
  'Housr 24 Coliving in Koramangala,Bangalore,37,"60,751",2,"3,120",2,"3,120",2,"3,891"',
  'Housr Garrett,Bangalore,0,0,0,0,0,0,0,0',
  'Vizag,Vizag,275,"3,36,371",16,"14,627",14,"14,072",20,"24,587"'
].join('\n');
const AVAIL = [
  'Property,City,Total,Rates,12-11,12-12,12-13',
  'Housr Malibu Town,Gurugram,61,1250,2,4,5',
  'Housr Wakad,Pune,517,1850,0,0,33',
  'HSR-1,Bangalore,322,1650,0,11,18',
  'Housr 24 Koramangala,Bangalore,13,,0,0,0',
  'Garrett,Bangalore,46,1650,0,1,3',
  'Vizag,Vizag,158,1000,0,0,10'
].join('\n');
const ARR = [
  'Property Name,City,10/12/2026,11/12/2026,12/12/2026',
  'Housr Malibu Town,Gurugram,1229,1421,1680',
  'Housr Wakad,Pune,1698,1753,1756',
  'HSR-1,Bangalore,1054,1351,1268',
  'Vizag,Vizag,914,1005,1229'
].join('\n');

const data = parseShortStaySheets({ booked: BOOKED, availability: AVAIL, arr: ARR }, '2026-12-11');

describe('short-stay bookings sheet', () => {
  it('reads quoted Indian-format numbers and CSV quoting', () => {
    expect(num('"5,685"'.replace(/"/g, ''))).toBe(5685);
    expect(num('10,54,283')).toBe(1054283);
    expect(num('')).toBeNull();
    expect(num('Gurugram')).toBeNull();
    expect(parseCsv('a,"1,2",b\r\nc,"say ""hi""",d')).toEqual([['a', '1,2', 'b'], ['c', 'say "hi"', 'd']]);
  });

  it('matches the same building across spellings', () => {
    expect(propertyKey('HSR-1')).toBe(propertyKey('Housr HSR 1'));
    expect(propertyKey('Garrett')).toBe(propertyKey('Housr Garrett'));
    expect(propertyKey('Housr 24 Koramangala')).toBe(propertyKey('Housr 24 Coliving in Koramangala'));
    expect(propertyKey('Housr Malibu Town')).not.toBe(propertyKey('Housr Wakad'));
  });

  it('every property the dashboard tracks (Rate_Rules / Property_Master names) finds its row in both sheet tabs', () => {
    // Spellings as they appear in "Daily Booked" and in "Daily Availability SS Rooms" (11 Dec 2026).
    const BOOKED_NAMES = ['Housr Wakad', 'Housr 78 Madhapur', 'Housr HSR 1', 'Housr 38 Kondapur', 'Housr Coliving South City-I', 'Housr Sector 42',
      'Housr Q City', 'Vizag', 'Housr Phase 1', 'Housr 38 Medanta', 'Housr 36 Coliving', 'Housr 49 Spaze IT', 'Housr 50 Sia Life',
      'Housr 46 M2K Corp', 'Housr Homes South City 1'];
    const AVAIL_NAMES = BOOKED_NAMES.map((n) => (n === 'Housr HSR 1' ? 'HSR-1' : n));
    for (const name of TRACKED_PROPERTIES) {
      expect(BOOKED_NAMES.map(propertyKey), name).toContain(propertyKey(name));
      expect(AVAIL_NAMES.map(propertyKey), name).toContain(propertyKey(name));
    }
  });

  it('Malibu on 11 Dec: 4 sold + 2 empty = 6 rooms, ₹1,421 average, not sold out', () => {
    expect(bookingFor(data, 'Housr Malibu Town', '2026-12-11')).toEqual({
      property: 'Housr Malibu Town', night: '2026-12-11', sold: 4, revenue: 5685, arr: 1421, empty: 2, total: 6, soldOut: false
    });
  });

  it('sold out = no empty rooms and at least one sold, with the ARR it sold at', () => {
    const wakad = bookingFor(data, 'Housr Wakad', '2026-12-11');
    expect(wakad).toMatchObject({ sold: 45, empty: 0, total: 45, arr: 1753, soldOut: true });
    expect(bookingFor(data, 'HSR-1', '2026-12-11')).toMatchObject({ sold: 25, empty: 0, arr: 1351, soldOut: true });
    // Sold out with no ARR row: price = revenue ÷ rooms (3,120 ÷ 2).
    expect(bookingFor(data, 'Housr 24 Koramangala', '2026-12-11')).toMatchObject({ sold: 2, arr: 1560, soldOut: true });
    // Nothing sold and nothing empty is not "sold out".
    expect(bookingFor(data, 'Garrett', '2026-12-11')).toMatchObject({ sold: 0, empty: 0, total: 0, arr: null, soldOut: false });
  });

  it('skips the city summary rows (a number where the city should be)', () => {
    // The "Vizag" city row (445 nights) must not shadow the Vizag property row.
    expect(bookingFor(data, 'Vizag', '2026-12-11')).toMatchObject({ sold: 14, revenue: 14072, arr: 1005, empty: 0, soldOut: true });
    expect(bookingFor(data, 'Gurgaon', '2026-12-11')).toBeNull();
  });

  it('days before the empty-rooms tab starts still show rooms sold and the average price', () => {
    expect(bookingFor(data, 'Housr Malibu Town', '2026-12-10')).toMatchObject({ sold: 6, arr: 1229, empty: null, total: null, soldOut: false });
  });

  it('a property the sheet does not have gives nothing', () => {
    expect(bookingFor(data, 'Housr Q City', '2026-12-11')).toBeNull();
  });
});
