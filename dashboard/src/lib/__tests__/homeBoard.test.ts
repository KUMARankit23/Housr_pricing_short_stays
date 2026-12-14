import { describe, expect, it } from 'vitest';
import { nearbyStatus, type HotelLine } from '../homeBoard';
import type { PriceCell } from '../simpleView';
import type { Competitor } from '../compAnalytics';

const price = (amount: number): PriceCell => ({ kind: 'price', amount });
const sold: PriceCell = { kind: 'sold_out', site: 'makemytrip' };
const none: PriceCell = { kind: 'none' };
const notListed: PriceCell = { kind: 'not_listed' };
const hotel = (mmt: PriceCell, from: string | null = null): HotelLine =>
  ({ competitor: { compId: String(Math.random()) } as Competitor, cells: [mmt, none], from: [from, null] });

describe('nearbyStatus: our price against nearby hotels on MakeMyTrip', () => {
  const hotels = [hotel(price(1500)), hotel(price(2500)), hotel(sold)];

  it('cheapest / N cheaper when we have a price', () => {
    expect(nearbyStatus(price(1400), hotels, 0)).toEqual({ kind: 'cheapest', of: 2 });
    expect(nearbyStatus(price(2000), hotels, 0)).toEqual({ kind: 'cheaper', count: 1, of: 2 });
  });

  it('we are sold out: says so (not "Not checked"), with how many nearby hotels still have rooms', () => {
    expect(nearbyStatus(sold, hotels, 0)).toEqual({ kind: 'sold_out', open: 2 });
    expect(nearbyStatus(sold, [hotel(sold)], 0)).toEqual({ kind: 'sold_out', open: 0 });
  });

  it('sold out with an ARR: compares what our rooms sold at with the open hotels', () => {
    const arr = { price: 2000, night: '2026-12-14' };
    expect(nearbyStatus(sold, hotels, 0, undefined, arr)).toEqual({ kind: 'sold_out', open: 2, arr: 2000, arrNight: '2026-12-14', cheaper: 1 });
    expect(nearbyStatus(sold, hotels, 0, undefined, { price: 1400, night: '2026-12-13' })).toMatchObject({ kind: 'sold_out', arr: 1400, arrNight: '2026-12-13', cheaper: 0 });
    // Not on MakeMyTrip but sold out on our website: same comparison.
    expect(nearbyStatus(notListed, hotels, 0, sold, arr)).toMatchObject({ kind: 'sold_out', cheaper: 1 });
  });

  it('sold out without an ARR stays a plain sold out', () => {
    expect(nearbyStatus(sold, hotels, 0, undefined, { price: null, night: null })).toEqual({ kind: 'sold_out', open: 2 });
    expect(nearbyStatus(sold, hotels, 0, undefined, null)).toEqual({ kind: 'sold_out', open: 2 });
  });

  it('an ARR never changes the answer when we have a price of our own', () => {
    expect(nearbyStatus(price(1400), hotels, 0, undefined, { price: 9999, night: '2026-12-14' })).toEqual({ kind: 'cheapest', of: 2 });
  });

  it('an older reading of a hotel does not count as open tonight', () => {
    expect(nearbyStatus(sold, [hotel(price(1500), '2026-12-12')], 0)).toEqual({ kind: 'sold_out', open: 0 });
  });

  it('not on MakeMyTrip: sold out when our website is sold out, else "not listed"', () => {
    expect(nearbyStatus(notListed, hotels, 0, sold)).toEqual({ kind: 'sold_out', open: 2 });
    expect(nearbyStatus(notListed, hotels, 0, price(1200))).toEqual({ kind: 'not_listed' });
  });

  it('still "unknown" when our price is simply missing, and "none" with no hotels set', () => {
    expect(nearbyStatus(none, hotels, 0)).toEqual({ kind: 'unknown' });
    expect(nearbyStatus(price(1000), [hotel(none)], 0)).toEqual({ kind: 'unknown' });
    expect(nearbyStatus(sold, [], 0)).toEqual({ kind: 'none' });
  });
});
