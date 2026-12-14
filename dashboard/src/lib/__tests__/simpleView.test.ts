import { describe, expect, it } from 'vitest';
import { cellText, listedOr, type PriceCell } from '../simpleView';

const none: PriceCell = { kind: 'none' };

describe('listedOr: a hotel with no page on a site says "Not listed", not "—"', () => {
  it('no link and nothing read → Not listed', () => {
    const c = listedOr(none, '');
    expect(c).toEqual({ kind: 'not_listed' });
    expect(cellText(c)).toBe('Not listed');
    expect(listedOr(none, undefined).kind).toBe('not_listed');
    expect(listedOr(none, '   ').kind).toBe('not_listed');
  });
  it('has a link but no reading yet → stays "—" (it can still be collected)', () => {
    const c = listedOr(none, 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1');
    expect(c.kind).toBe('none');
    expect(cellText(c)).toBe('—');
  });
  it('links not loaded yet → never claims "Not listed"', () => {
    expect(listedOr(none, '', false).kind).toBe('none');
  });
  it('a reading always wins, link or not', () => {
    const price: PriceCell = { kind: 'price', amount: 1105 };
    const sold: PriceCell = { kind: 'sold_out', site: 'makemytrip' };
    const range: PriceCell = { kind: 'range', low: 1, high: 2, from: 1, basis: 'all' };
    expect(listedOr(price, '')).toBe(price);
    expect(listedOr(sold, '')).toBe(sold);
    expect(listedOr(range, '')).toBe(range);
  });
});
