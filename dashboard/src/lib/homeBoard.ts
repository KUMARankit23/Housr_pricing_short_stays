/**
 * The Home page ("Tonight"): one row per Housr property with everything about it for one night.
 * Nothing new is calculated here: every cell comes from the same helpers the Prices and
 * Competitors tabs use (simpleView, siteEstimate, roomAvailability, ratings), so the numbers match
 * those tabs exactly. This file only puts them side by side and counts them for the top tiles.
 */
import type { PricingRecord } from '../types/pricing';
import type { PropertyView } from '../hooks/usePricingRecords';
import type { CompPrice, Competitor, RateRule } from './compAnalytics';
import { cellOf, cheapestOf, lastKnownCompRows, latestCompRows, latestPropertyRows, listedOr, soldOutLikeWebsite, type PriceCell } from './simpleView';
import { goibiboOrEstimate, goibiboRanges, rangeFor, type Reading } from './siteEstimate';
import { roomsFor, type RoomStatus, type RoomsNight } from './roomAvailability';
import { RATING_SITES, type SiteRatings } from './ratings';
import { checkinDay } from './stayDate';
import { byPortfolioOrder } from './portfolio';
import { fmtInt, formatINR } from './format';

/** The three places a room can be booked, in column order. */
export const HOME_SITES = [
  { id: 'housr', label: 'Housr website' },
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;
/** The two booking sites nearby hotels are compared on. */
export const NEARBY_SITES = [
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;
export type NearbySite = 0 | 1;

/** One nearby hotel: its MakeMyTrip and Goibibo cells; `from[i]` = the earlier night cell i is from. */
export interface HotelLine {
  competitor: Competitor;
  cells: [PriceCell, PriceCell];
  from: [string | null, string | null];
}

/** Our price against the nearby hotels on one site, for the chosen night only. */
export type NearbyStatus =
  | { kind: 'cheapest'; of: number }
  | { kind: 'cheaper'; count: number; of: number }
  /**
   * We are sold out for this night. `open` = nearby hotels with a price tonight. When we know what
   * our rooms last sold at (ARR: tonight's, else the latest earlier night's), `arr` is that price,
   * `arrNight` its night, and `cheaper` how many of the open hotels are cheaper than it.
   */
  | { kind: 'sold_out'; open: number; arr?: number; arrNight?: string | null; cheaper?: number }
  /** We have no page on this site (and are not sold out on our website). */
  | { kind: 'not_listed' }
  /** Our price or every hotel's price is missing for this night. */
  | { kind: 'unknown' }
  /** No nearby hotels are set up for this property. */
  | { kind: 'none' };

export interface HomeRow {
  property: PropertyView;
  /** Housr website, MakeMyTrip, Goibibo (Goibibo may be an estimate, as on the Prices tab). */
  cells: [PriceCell, PriceCell, PriceCell];
  /** The lowest real price of the three (estimates and sold-out do not count). */
  cheapest: number | null;
  /** Index into HOME_SITES of the first site at the lowest price. */
  cheapestSite: number | null;
  /** Our MakeMyTrip and Goibibo cells as the Competitors tab shows them. */
  ours: [PriceCell, PriceCell];
  hotels: HotelLine[];
  /** Against nearby hotels on MakeMyTrip, then Goibibo. */
  nearby: [NearbyStatus, NearbyStatus];
  rooms: RoomsNight | null;
  /** No room is available that night (same rule as the rooms band). */
  soldOut: boolean;
  ratings: SiteRatings | undefined;
}

const lower = (name: string) => name.trim().toLowerCase();

/** How many nearby hotels are cheaper than us on one site, counting tonight's real prices only. */
export function nearbyStatus(ours: PriceCell, hotels: HotelLine[], site: NearbySite, website?: PriceCell, arr?: { price: number | null; night: string | null } | null): NearbyStatus {
  if (!hotels.length) return { kind: 'none' };
  const priced = hotels.flatMap(h => {
    const cell = h.cells[site];
    return cell.kind === 'price' && !h.from[site] ? [cell.amount] : [];
  });
  // Sold out on this site, or not on this site at all and sold out on our own website.
  if (ours.kind === 'sold_out' || (ours.kind === 'not_listed' && website?.kind === 'sold_out')) {
    const last = arr?.price;
    if (typeof last !== 'number' || !Number.isFinite(last) || last <= 0) return { kind: 'sold_out', open: priced.length };
    return { kind: 'sold_out', open: priced.length, arr: last, arrNight: arr?.night ?? null, cheaper: priced.filter(amount => amount < last).length };
  }
  if (ours.kind === 'not_listed') return { kind: 'not_listed' };
  if (ours.kind !== 'price') return { kind: 'unknown' };
  if (!priced.length) return { kind: 'unknown' };
  const count = priced.filter(amount => amount < ours.amount).length;
  return count ? { kind: 'cheaper', count, of: priced.length } : { kind: 'cheapest', of: priced.length };
}

export interface HomeInput {
  properties: PropertyView[];
  records: PricingRecord[];
  competitors: Competitor[];
  rules: RateRule[];
  compPrices: CompPrice[];
  rooms: RoomStatus | null;
  ratingsOf: (name: string) => SiteRatings | undefined;
  night: string;
}

/** One row per property, in the agreed portfolio order. */
export function buildHomeRows({ properties, records, competitors, rules, compPrices, rooms, ratingsOf, night }: HomeInput): HomeRow[] {
  const own = latestPropertyRows(records, night);
  const comp = latestCompRows(compPrices, night);
  const earlier = lastKnownCompRows(compPrices, night);
  // Same two estimates as the tabs: Prices keys the Goibibo gap by property name, Competitors by "p:"/"c:".
  const priceRanges = goibiboRanges(records.map(r => ({ ...r, key: lower(r.property) })), night);
  const readings: Reading[] = [
    ...records.map(r => ({ ...r, key: `p:${lower(r.property)}` })),
    ...compPrices.map(p => ({ ...p, key: `c:${p.compId}` }))
  ];
  const compRanges = goibiboRanges(readings, night);
  const ruleOf = new Map(rules.map(rule => [lower(rule.housrProperty), rule]));

  return [...properties]
    .sort((a, b) => byPortfolioOrder(a.name, b.name))
    .map(property => {
      const key = lower(property.name);
      const cells = HOME_SITES.map(s => cellOf(own.get(`${key}|${s.id}`))) as [PriceCell, PriceCell, PriceCell];
      cells[2] = goibiboOrEstimate(cells[2], cells[1], rangeFor(priceRanges, key));
      // Our links are known once the property (with its booking link) is loaded.
      const known = !!property.housrUrl;
      const urlOf = (site: string) => (site === 'makemytrip' ? property.mmtUrl : site === 'goibibo' ? property.goibiboUrl : property.housrUrl);
      HOME_SITES.forEach((s, i) => { cells[i] = soldOutLikeWebsite(listedOr(cells[i], urlOf(s.id), known), cells[0]); });
      const cheapest = cheapestOf(cells);
      const cheapestSite = cheapest == null ? null : cells.findIndex(c => c.kind === 'price' && c.amount === cheapest);

      const ours = NEARBY_SITES.map(s => cellOf(own.get(`${key}|${s.id}`))) as [PriceCell, PriceCell];
      ours[1] = goibiboOrEstimate(ours[1], ours[0], rangeFor(compRanges, `p:${key}`));
      NEARBY_SITES.forEach((s, i) => { ours[i] = soldOutLikeWebsite(listedOr(ours[i], urlOf(s.id), known), cells[0]); });
      const rule = ruleOf.get(key);
      const hotels: HotelLine[] = !rule ? [] : competitors
        .filter(c => c.compSetId === rule.compSetId && c.isActive)
        .map(c => {
          const tonight = NEARBY_SITES.map(s => cellOf(comp.get(`${c.compId}|${s.id}`))) as [PriceCell, PriceCell];
          tonight[1] = goibiboOrEstimate(tonight[1], tonight[0], rangeFor(compRanges, `c:${c.compId}`));
          const from: [string | null, string | null] = [null, null];
          const shown = tonight.map((now, i) => {
            const old = now.kind === 'none' ? earlier.get(`${c.compId}|${NEARBY_SITES[i].id}`) : undefined;
            const cell = old ? cellOf(old) : now;
            from[i] = old && cell.kind !== 'none' ? checkinDay(old.checkin) : null;
            return listedOr(cell, NEARBY_SITES[i].id === 'makemytrip' ? c.makemytripUrl : c.goibiboUrl);
          }) as [PriceCell, PriceCell];
          return { competitor: c, cells: shown, from };
        });

      const night_rooms = rooms ? roomsFor(rooms, property.name, night) : null;
      return {
        property,
        cells,
        cheapest,
        cheapestSite: cheapestSite != null && cheapestSite >= 0 ? cheapestSite : null,
        ours,
        hotels,
        nearby: (() => {
          const arr = night_rooms ? { price: night_rooms.lastPrice, night: night_rooms.lastPriceNight } : null;
          return [nearbyStatus(ours[0], hotels, 0, cells[0], arr), nearbyStatus(ours[1], hotels, 1, cells[0], arr)] as [NearbyStatus, NearbyStatus];
        })(),
        rooms: night_rooms,
        soldOut: night_rooms?.available === 0,
        ratings: ratingsOf(property.name)
      };
    });
}

/** The mean of a property's star ratings across the sites that have one. */
export function averageRating(ratings: SiteRatings | undefined): number | null {
  const values = RATING_SITES.flatMap(s => (typeof ratings?.[s.id] === 'number' ? [ratings[s.id] as number] : []));
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export interface HomeSummary {
  /** Properties whose Housr-website price is the lowest of the sites read that night. */
  website: { yes: number; of: number; not: string[] };
  /** Properties cheaper than every nearby hotel on MakeMyTrip that night. */
  nearby: { yes: number; of: number; not: string[] };
  rooms: { sold: number; total: number; empty: number; soldOut: string[] } | null;
  /** Average guest rating out of 5 across the properties shown. */
  rating: number | null;
}

/** The numbers on the four top tiles, counted from the rows on screen. */
export function summarize(rows: HomeRow[]): HomeSummary {
  const website = { yes: 0, of: 0, not: [] as string[] };
  const nearby = { yes: 0, of: 0, not: [] as string[] };
  let sold = 0, total = 0, empty = 0, counted = 0;
  const soldOut: string[] = [];
  const stars: number[] = [];
  for (const row of rows) {
    const ours = row.cells[0];
    const others = [row.cells[1], row.cells[2]].flatMap(c => (c.kind === 'price' ? [c.amount] : []));
    if (ours.kind === 'price' && others.length) {
      website.of++;
      if (ours.amount <= Math.min(...others)) website.yes++; else website.not.push(row.property.name);
    }
    const n = row.nearby[0];
    if (n.kind === 'cheapest' || n.kind === 'cheaper') {
      nearby.of++;
      if (n.kind === 'cheapest') nearby.yes++; else nearby.not.push(row.property.name);
    }
    if (row.rooms?.total != null && row.rooms.sold != null && row.rooms.available != null) {
      counted++;
      sold += row.rooms.sold; total += row.rooms.total; empty += row.rooms.available;
    }
    if (row.soldOut) soldOut.push(row.property.name);
    const avg = averageRating(row.ratings);
    if (avg != null) stars.push(avg);
  }
  return {
    website,
    nearby,
    rooms: counted ? { sold, total, empty, soldOut } : null,
    rating: stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null
  };
}

/** "about ₹2,750–3,010": a Goibibo price estimated from MakeMyTrip, in words. */
export const rangeText = (cell: Extract<PriceCell, { kind: 'range' }>) => `about ${formatINR(cell.low)}–${fmtInt(cell.high)}`;

/** "Housr 49 Spaze IT" → "49 Spaze IT": shorter names for the tiles. */
export const shortName = (name: string) => name.replace(/^Housr\s+(Coliving\s+)?/i, '').trim() || name;

/** "A, B" or "A, B +2 more". */
export function nameList(names: string[], max = 2): string {
  const shown = names.slice(0, max).map(shortName).join(', ');
  return names.length > max ? `${shown} +${names.length - max} more` : shown;
}
