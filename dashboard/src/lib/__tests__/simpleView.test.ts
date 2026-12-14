import { describe, expect, it } from 'vitest';
import { cellText, listedOr, soldOutLikeWebsite, type PriceCell } from '../simpleView';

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

describe('soldOutLikeWebsite: sold out on our own website = sold out on every site', () => {
  const site: PriceCell = { kind: 'sold_out', site: 'housr', at: '2026-12-14 13:46:36' };

  it('a MakeMyTrip/Goibibo price, range or missing reading becomes sold out "per our site"', () => {
    for (const cell of [{ kind: 'price', amount: 1290 }, { kind: 'range', low: 1, high: 2, from: 1, basis: 'all' }, { kind: 'none' }] as PriceCell[]) {
      const out = soldOutLikeWebsite(cell, site);
      expect(out).toEqual({ kind: 'sold_out', site: 'housr', at: '2026-12-14 13:46:36', estimated: true });
      expect(cellText(out)).toBe('Sold out');
    }
  });
  it('a site we are not on stays "Not listed"; a sold out seen there keeps its own note', () => {
    expect(soldOutLikeWebsite({ kind: 'not_listed' }, site).kind).toBe('not_listed');
    const seen: PriceCell = { kind: 'sold_out', site: 'makemytrip', at: 'x' };
    expect(soldOutLikeWebsite(seen, site)).toBe(seen);
  });
  it('rooms on our website: the other sites are left as read', () => {
    const p: PriceCell = { kind: 'price', amount: 1290 };
    expect(soldOutLikeWebsite(p, { kind: 'price', amount: 1470 })).toBe(p);
    expect(soldOutLikeWebsite(p, { kind: 'none' })).toBe(p);
  });
});
