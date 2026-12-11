import { describe, expect, it } from 'vitest';
import { num, parseRoomStatus, propertyKey, roomsFor, type RoomStatus } from '../roomAvailability';
import { TRACKED_PROPERTIES } from '../portfolio';

// Rows as the "Daily Availability SS Rooms" tab shows them (11 Dec 2026, from Anish's sample).
const AVAIL = [
  ['Property', 'City', 'Total', 'Rates', '12-11', '12-12', '12-13'],
  ['Housr Malibu Town', 'Gurugram', '61', '1250', '2', '4', '5'],
  ['Housr Wakad', 'Pune', '517', '1,850', '0', '0', '33'],
  ['HSR-1', 'Bangalore', '322', '1650', '0', '11', '18'],
  ['Housr 24 Koramangala', 'Bangalore', '13', '', '0', '0', '0'],
  ['Garrett', 'Bangalore', '46', '1650', '0', '1', ''],
  ['Gurgaon', '1,510.11', '9', '9', '9', '9', '9'],
  ['Vizag', 'Vizag', '158', '1000', '0', '0', '10']
];
// "Daily Booked" as Apps Script sends it: rooms sold per night (revenue already removed).
const SOLD = [
  ['Property', 'City', '10.Dec', '11.Dec', '12.Dec'],
  ['Housr Malibu Town', 'Gurugram', '6', '4', '1'],
  ['Housr Wakad', 'Pune', '32', '45', '55'],
  ['Housr HSR 1', 'Bangalore', '27', '25', '12'],
  ['Vizag', 'Vizag', '16', '14', '20']
];
// "Daily ARR": average price per sold room (day/month/year headers).
const PRICE = [
  ['Property', 'City', '10/12/2026', '11/12/2026', '12/12/2026'],
  ['Housr Malibu Town', 'Gurugram', '1229', '1,421', '1680'],
  ['Housr Wakad', 'Pune', '1698', '1753', '']
];
const data = parseRoomStatus({ available: AVAIL, sold: SOLD, price: PRICE }, '2026-12-11');
const avail = (d: RoomStatus, p: string, n: string) => roomsFor(d, p, n)?.available ?? null;

describe('room availability (bookings sheet, availability tab)', () => {
  it('reads Indian-format numbers', () => {
    expect(num('1,850')).toBe(1850);
    expect(num('')).toBeNull();
    expect(num('Gurugram')).toBeNull();
  });

  it('matches the same building across spellings', () => {
    expect(propertyKey('HSR-1')).toBe(propertyKey('Housr HSR 1'));
    expect(propertyKey('Garrett')).toBe(propertyKey('Housr Garrett'));
    expect(propertyKey('Housr 24 Koramangala')).toBe(propertyKey('Housr 24 Coliving in Koramangala'));
    expect(propertyKey('Housr Malibu Town')).not.toBe(propertyKey('Housr Wakad'));
  });

  it('every property the dashboard tracks finds its row (availability tab spellings, 11 Dec 2026)', () => {
    const NAMES = ['Housr Wakad', 'Housr 78 Madhapur', 'HSR-1', 'Housr 38 Kondapur', 'Housr Coliving South City-I', 'Housr Sector 42',
      'Housr Q City', 'Vizag', 'Housr Phase 1', 'Housr 38 Medanta', 'Housr 36 Coliving', 'Housr 49 Spaze IT', 'Housr 50 Sia Life',
      'Housr 46 M2K Corp', 'Housr Homes South City 1'].map(propertyKey);
    for (const name of TRACKED_PROPERTIES) expect(NAMES, name).toContain(propertyKey(name));
  });

  it('rooms available per night, by any spelling', () => {
    expect(avail(data, 'Housr Malibu Town', '2026-12-11')).toBe(2);
    expect(avail(data, 'Housr Malibu Town', '2026-12-13')).toBe(5);
    expect(avail(data, 'Housr Wakad', '2026-12-11')).toBe(0);
    expect(avail(data, 'Housr HSR 1', '2026-12-12')).toBe(11);
    expect(avail(data, 'Housr Garrett', '2026-12-12')).toBe(1);
  });

  it('a blank cell, a missing night or an unknown property gives null (not 0)', () => {
    expect(avail(data, 'Garrett', '2026-12-13')).toBeNull();
    expect(avail(data, 'Housr Malibu Town', '2026-12-20')).toBeNull();
    expect(avail(data, 'Housr Q City', '2026-12-11')).toBeNull();
  });

  it('skips city summary rows and the Total / Rates columns', () => {
    expect(avail(data, 'Gurgaon', '2026-12-11')).toBeNull();
    expect(avail(data, 'Vizag', '2026-12-13')).toBe(10);
  });

  it('available and sold for the same night, matched across the two tabs\' spellings', () => {
    expect(roomsFor(data, 'Housr Malibu Town', '2026-12-11')).toMatchObject({ total: 6, available: 2, sold: 4 });
    expect(roomsFor(data, 'Housr Wakad', '2026-12-11')).toMatchObject({ total: 45, available: 0, sold: 45 });
    // "HSR-1" in the availability tab, "Housr HSR 1" in Daily Booked.
    expect(roomsFor(data, 'HSR-1', '2026-12-12')).toMatchObject({ total: 23, available: 11, sold: 12 });
    expect(roomsFor(data, 'Vizag', '2026-12-11')).toMatchObject({ total: 14, available: 0, sold: 14 });
  });

  it('a night only one tab has keeps the other as null, and no total', () => {
    expect(roomsFor(data, 'Housr Malibu Town', '2026-12-10')).toMatchObject({ total: null, available: null, sold: 6 });
    expect(roomsFor(data, 'Housr Malibu Town', '2026-12-13')).toMatchObject({ total: null, available: 5, sold: null });
  });

  it('last sold price: that night\'s average price, else the latest earlier night that has one', () => {
    expect(roomsFor(data, 'Housr Malibu Town', '2026-12-11')).toMatchObject({ lastPrice: 1421, lastPriceNight: '2026-12-11' });
    expect(roomsFor(data, 'Housr Malibu Town', '2026-12-12')).toMatchObject({ lastPrice: 1680, lastPriceNight: '2026-12-12' });
    // Wakad has no price on 12 Dec: the 11 Dec price, marked with its night.
    expect(roomsFor(data, 'Housr Wakad', '2026-12-12')).toMatchObject({ lastPrice: 1753, lastPriceNight: '2026-12-11' });
    // Never a later night's price.
    expect(roomsFor(data, 'HSR-1', '2026-12-11')).toMatchObject({ lastPrice: null, lastPriceNight: null });
  });

  it('day.month headers (11.Dec) roll over the year end too', () => {
    const d = parseRoomStatus({ sold: [['Property', 'City', '31.Dec', '1.Jan'], ['Housr Wakad', 'Pune', '7', '8']] }, '2026-12-30');
    expect(roomsFor(d, 'Housr Wakad', '2026-12-31')?.sold).toBe(7);
    expect(roomsFor(d, 'Housr Wakad', '2027-01-01')?.sold).toBe(8);
  });

  it('month-day headers roll over the year end', () => {
    const d = parseRoomStatus({ available: [['Property', 'City', '12-31', '1-1'], ['Housr Wakad', 'Pune', '3', '4']] }, '2026-12-30');
    expect(avail(d, 'Housr Wakad', '2026-12-31')).toBe(3);
    expect(avail(d, 'Housr Wakad', '2027-01-01')).toBe(4);
    const e = parseRoomStatus({ available: [['Property', 'City', '12-31', '1-2'], ['Housr Wakad', 'Pune', '3', '4']] }, '2027-01-02');
    expect(avail(e, 'Housr Wakad', '2026-12-31')).toBe(3);
    expect(avail(e, 'Housr Wakad', '2027-01-02')).toBe(4);
  });
});
