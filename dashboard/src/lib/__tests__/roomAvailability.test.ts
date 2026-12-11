import { describe, expect, it } from 'vitest';
import { num, parseRoomAvailability, propertyKey, roomsAvailable } from '../roomAvailability';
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
const data = parseRoomAvailability(AVAIL, '2026-12-11');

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
    expect(roomsAvailable(data, 'Housr Malibu Town', '2026-12-11')).toBe(2);
    expect(roomsAvailable(data, 'Housr Malibu Town', '2026-12-13')).toBe(5);
    expect(roomsAvailable(data, 'Housr Wakad', '2026-12-11')).toBe(0);
    expect(roomsAvailable(data, 'Housr HSR 1', '2026-12-12')).toBe(11);
    expect(roomsAvailable(data, 'Housr Garrett', '2026-12-12')).toBe(1);
  });

  it('a blank cell, a missing night or an unknown property gives null (not 0)', () => {
    expect(roomsAvailable(data, 'Garrett', '2026-12-13')).toBeNull();
    expect(roomsAvailable(data, 'Housr Malibu Town', '2026-12-20')).toBeNull();
    expect(roomsAvailable(data, 'Housr Q City', '2026-12-11')).toBeNull();
  });

  it('skips city summary rows and the Total / Rates columns', () => {
    expect(roomsAvailable(data, 'Gurgaon', '2026-12-11')).toBeNull();
    expect(roomsAvailable(data, 'Vizag', '2026-12-13')).toBe(10);
  });

  it('month-day headers roll over the year end', () => {
    const d = parseRoomAvailability([['Property', 'City', '12-31', '1-1'], ['Housr Wakad', 'Pune', '3', '4']], '2026-12-30');
    expect(roomsAvailable(d, 'Housr Wakad', '2026-12-31')).toBe(3);
    expect(roomsAvailable(d, 'Housr Wakad', '2027-01-01')).toBe(4);
    const e = parseRoomAvailability([['Property', 'City', '12-31', '1-2'], ['Housr Wakad', 'Pune', '3', '4']], '2027-01-02');
    expect(roomsAvailable(e, 'Housr Wakad', '2026-12-31')).toBe(3);
    expect(roomsAvailable(e, 'Housr Wakad', '2027-01-02')).toBe(4);
  });
});
