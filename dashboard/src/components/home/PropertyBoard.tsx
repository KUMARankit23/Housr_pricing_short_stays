import { Check, ChevronLeft, MapPin, Star } from 'lucide-react';
import { PropertyPhoto } from '../brand/PropertyPhoto';
import { CellNote } from '../simple/PriceTag';
import { HOME_SITES, NEARBY_SITES, rangeText, type HomeRow, type NearbyStatus } from '../../lib/homeBoard';
import { type PriceCell } from '../../lib/simpleView';
import { cellLink } from '../../lib/siteEstimate';
import { RATING_SITES, type SiteRatings } from '../../lib/ratings';
import { formatInr } from '../../lib/roomAvailability';
import { fmtInt, formatINR } from '../../lib/format';
import { formatDay } from '../../lib/stayDate';
import type { Competitor } from '../../lib/compAnalytics';

/** Five stars, filled up to the rating. */
export const Stars: React.FC<{ value: number | null }> = ({ value }) => (
  <span className="hb-stars" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(5, value ?? 0)) * 20}%` }} /></span>
);

/** Under a property name: its guest rating (out of 5) on MakeMyTrip, Goibibo and Google, e.g. "★ MMT 4.2 · Goibibo 3.8 · Google —". */
export const RatingLine: React.FC<{ ratings: SiteRatings | undefined }> = ({ ratings }) => (
  <span className="hb-rt" aria-label={`Guest rating out of 5: ${RATING_SITES.map(s => `${s.label} ${typeof ratings?.[s.id] === 'number' ? (ratings[s.id] as number).toFixed(1) : 'not read'}`).join(', ')}`}>
    <Star aria-hidden="true" size={11} strokeWidth={2.5} />
    {RATING_SITES.map(s => {
      const value = ratings?.[s.id];
      return (
        <span key={s.id} className="hb-rt-s" data-none={typeof value !== 'number' || undefined}>
          <small>{s.short}</small>{typeof value === 'number' ? value.toFixed(1) : '—'}
        </span>
      );
    })}
  </span>
);

/** "We are cheapest" / "2 hotels cheaper" / "We are sold out" / "Not checked". */
export const NearbyPill: React.FC<{ status: NearbyStatus }> = ({ status }) => {
  if (status.kind === 'none') return <span className="hb-pill">No hotels set</span>;
  if (status.kind === 'sold_out') {
    const open = status.open === 0 ? 'No nearby hotel has a price tonight either' : `${status.open} nearby ${status.open === 1 ? 'hotel has' : 'hotels have'} rooms tonight`;
    // Sold out, but we know what our rooms sold at: the same labels as a priced property,
    // worked out from that price (the row already says sold out).
    if (status.arr != null && status.open > 0) {
      const when = status.arrNight ? ` on ${formatDay(status.arrNight)}` : '';
      const tip = `Sold out tonight: compared at the price our rooms sold at${when} (${formatINR(status.arr)}), against ${open.toLowerCase()}.`;
      return status.cheaper
        ? <span className="hb-pill hb-pill-bad" title={tip}><i aria-hidden="true" />{status.cheaper} {status.cheaper === 1 ? 'hotel' : 'hotels'} cheaper</span>
        : <span className="hb-pill hb-pill-good" title={tip}><i aria-hidden="true" />We are cheapest</span>;
    }
    return <span className="hb-pill hb-pill-full" title={open}><i aria-hidden="true" />We are sold out<span className="sr-only">. {open}.</span></span>;
  }
  if (status.kind === 'not_listed') return <span className="hb-pill" title="This property has no page on this site">Not listed</span>;
  if (status.kind === 'unknown') return <span className="hb-pill">Not checked</span>;
  if (status.kind === 'cheapest') return <span className="hb-pill hb-pill-good"><i aria-hidden="true" />We are cheapest</span>;
  return <span className="hb-pill hb-pill-bad"><i aria-hidden="true" />{status.count} {status.count === 1 ? 'hotel' : 'hotels'} cheaper</span>;
};

/** One line of the nearby-hotels table: us or a hotel, with its MakeMyTrip and Goibibo cells. */
interface NearbyLine {
  key: string;
  name: string;
  cells: [PriceCell, PriceCell];
  from: [string | null, string | null];
  competitor?: Competitor;
}

/** A price read for the chosen night (not an older reading, an estimate or sold out). */
const tonight = (line: NearbyLine, i: number) => {
  const cell = line.cells[i];
  return cell.kind === 'price' && !line.from[i] ? cell.amount : null;
};

/** One cell of the nearby-hotels table. */
const NearbyCell: React.FC<{ line: NearbyLine; site: number; low: boolean }> = ({ line, site, low }) => {
  const cell = line.cells[site];
  const from = line.from[site];
  if (cell.kind === 'price') {
    return from
      ? <span className="hb-nc hb-nc-old">{formatINR(cell.amount)}<small>on {formatDay(from)}</small></span>
      : <span className="hb-nc"><span className="hb-pc" data-low={low || undefined}>{formatINR(cell.amount)}</span></span>;
  }
  // Narrow column: the range, with "estimate" under it (the list says "about ₹…").
  if (cell.kind === 'range') return <span className="hb-nc hb-nc-old" title="Estimated from the MakeMyTrip price">{formatINR(cell.low)}–{fmtInt(cell.high)}<small>estimate</small></span>;
  if (cell.kind === 'sold_out') return <span className="hb-nc"><span className="hb-pill hb-pill-sm">Sold out</span>{from && <small>on {formatDay(from)}</small>}</span>;
  if (cell.kind === 'not_listed') return <span className="hb-nc hb-nc-na" title="This hotel has no page on this site">Not listed</span>;
  return <span className="hb-nc hb-nc-na">Not checked</span>;
};

interface PropertyBoardProps {
  row: HomeRow;
  night: string;
  /** Rooms come from the bookings sheet: still loading, or could not be read. */
  roomsState: 'ready' | 'loading' | 'error';
  /** The board is a sheet over the list (the whole screen on phones); this closes it. */
  onBack: () => void;
  /** The word on that button: "Close" (the sheet), "Back" (phones). */
  backLabel?: string;
  onPriceDetails: () => void;
  onHotel: (competitor: Competitor) => void;
  onReviews: () => void;
}

/** The scoreboard of one property (a sheet from the right): its three prices, nearby hotels, rooms and guest rating. */
export const PropertyBoard: React.FC<PropertyBoardProps> = ({ row, night, roomsState, onBack, backLabel = 'Back', onPriceDetails, onHotel, onReviews }) => {
  const { property, cells, cheapest, cheapestSite, rooms } = row;

  // Us on top, then the hotels by tonight's MakeMyTrip price (then Goibibo); hotels without a price last.
  const us: NearbyLine = { key: 'us', name: 'Housr', cells: row.ours, from: [null, null] };
  const order = (line: NearbyLine) => tonight(line, 0) ?? tonight(line, 1) ?? Number.POSITIVE_INFINITY;
  const hotels: NearbyLine[] = row.hotels
    .map(h => ({ key: h.competitor.compId, name: h.competitor.competitor, cells: h.cells, from: h.from, competitor: h.competitor }))
    .sort((a, b) => order(a) - order(b));
  const lines = [us, ...hotels];
  // Green = the lowest price in that column among tonight's prices (same rule as the Competitors table).
  const lowest = NEARBY_SITES.map((_, i) => {
    const amounts = lines.flatMap(l => { const v = tonight(l, i); return v == null ? [] : [v]; });
    return amounts.length ? Math.min(...amounts) : null;
  });
  const status = row.nearby[0];
  const pct = rooms?.total ? Math.round(((rooms.sold ?? 0) / rooms.total) * 100) : null;
  const priceNote = rooms?.lastPriceNight && rooms.lastPriceNight !== night ? `on ${formatDay(rooms.lastPriceNight)}` : null;

  return (
    <section className="hb-detail" aria-label={`${property.name}: prices, nearby hotels, rooms and guest rating`}>
      <div className="hb-hero">
        <PropertyPhoto name={property.name} className="hb-hero-photo" />
        <button type="button" className="hb-back" onClick={onBack}><ChevronLeft aria-hidden="true" size={16} />{backLabel}</button>
        {row.soldOut && <span className="hb-pill hb-pill-solid hb-hero-tag"><i aria-hidden="true" />Sold out</span>}
        <div className="hb-hero-title">
          <h2>{property.name}</h2>
          {property.city && <p><MapPin aria-hidden="true" size={13} />{property.city}</p>}
        </div>
      </div>

      <div className="hb-sec">
        <div className="hb-sec-head">
          <h3>Our price on 3 sites</h3>
          {cheapestSite != null && (
            <span className={`hb-pill ${cheapestSite === 0 ? 'hb-pill-good' : 'hb-pill-warn'}`}><i aria-hidden="true" />{cheapestSite === 0 ? 'Website' : HOME_SITES[cheapestSite].label} cheapest</span>
          )}
          <button type="button" className="hb-link hb-push" onClick={onPriceDetails}>Price details</button>
        </div>
        <div className="hb-chips">
          {HOME_SITES.map((s, i) => {
            const cell = cells[i];
            const best = cell.kind === 'price' && cell.amount === cheapest;
            return (
              <div key={s.id} className="hb-chip" data-best={best || undefined} data-none={cell.kind !== 'price' || undefined}>
                <span className="hb-chip-l">{s.label}</span>
                <span className="hb-chip-v">
                  {cell.kind === 'price' ? formatINR(cell.amount) : cell.kind === 'range' ? rangeText(cell) : cell.kind === 'sold_out' ? 'Sold out' : cell.kind === 'not_listed' ? 'Not listed' : 'Not checked'}
                </span>
                <span className="hb-chip-s">
                  {best ? <><Check aria-hidden="true" size={12} strokeWidth={3} />Cheapest</>
                    : cell.kind === 'price' && cheapest != null ? `${formatINR(cell.amount - cheapest)} more`
                      : cell.kind === 'range' ? 'estimate'
                        : <CellNote cell={cell} link={cellLink(cell, s.id, property, night)} />}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="hb-sec">
        <div className="hb-sec-head">
          <h3>Nearby hotels</h3>
          <NearbyPill status={status} />
        </div>
        {row.hotels.length === 0 ? (
          <p className="hb-empty-note">No nearby hotels added yet.</p>
        ) : (
          <div className="hb-nearby" role="group" aria-label="Our price and nearby hotels on MakeMyTrip and Goibibo">
            <div className="hb-nr hb-nr-head" aria-hidden="true">
              <span>Hotel</span>
              {NEARBY_SITES.map(s => <span key={s.id} className="hb-r">{s.label}</span>)}
            </div>
            {lines.map(line => {
              const body = (
                <>
                  <span className="hb-hn" title={line.name}>{line.name}{!line.competitor && <span className="hb-us">Us</span>}</span>
                  {NEARBY_SITES.map((s, i) => (
                    <span key={s.id} className="hb-r">
                      <NearbyCell line={line} site={i} low={tonight(line, i) != null && tonight(line, i) === lowest[i]} />
                    </span>
                  ))}
                </>
              );
              return line.competitor ? (
                <button key={line.key} type="button" className="hb-nr" onClick={() => onHotel(line.competitor!)} aria-label={`${line.name}: see more`}>{body}</button>
              ) : (
                <div key={line.key} className="hb-nr hb-nr-us">{body}</div>
              );
            })}
          </div>
        )}
      </div>

      <div className="hb-sec">
        <div className="hb-sec-head">
          <h3>Rooms</h3>
          {row.soldOut && <span className="hb-pill hb-pill-full"><i aria-hidden="true" />Sold out</span>}
        </div>
        {!rooms ? (
          <p className="hb-empty-note">
            {roomsState === 'loading' ? 'Loading rooms…' : roomsState === 'error' ? 'Rooms could not be loaded.' : 'Not in the bookings sheet for this night.'}
          </p>
        ) : (
          <>
            {pct != null && (
              <div className="hb-occ">
                <span className="hb-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                <b>{pct}% sold</b>
              </div>
            )}
            <dl className="hb-tiles">
              <div className="hb-tile"><dt>Total</dt><dd>{rooms.total ?? '—'}</dd></div>
              <div className="hb-tile"><dt><i aria-hidden="true" />Sold</dt><dd>{rooms.sold ?? '—'}</dd></div>
              <div className="hb-tile" data-zero={rooms.available === 0 || undefined}><dt><i aria-hidden="true" data-e />Empty</dt><dd>{rooms.available ?? '—'}</dd></div>
              <div className="hb-tile">
                <dt>Average price of sold rooms</dt>
                <dd>{formatInr(rooms.lastPrice)}{priceNote && <small> {priceNote}</small>}</dd>
              </div>
            </dl>
          </>
        )}
      </div>

      <div className="hb-sec">
        <div className="hb-sec-head">
          <h3>Guest rating (out of 5)</h3>
          <button type="button" className="hb-link hb-push" onClick={onReviews}>Reviews</button>
        </div>
        <dl className="hb-tiles hb-tiles-3">
          {RATING_SITES.map(s => {
            const value = row.ratings?.[s.id];
            return (
              <div key={s.id} className="hb-tile">
                <dt>{s.label}</dt>
                <dd>{typeof value === 'number' ? value.toFixed(1) : '—'}</dd>
                <dd className="hb-tile-stars"><Stars value={typeof value === 'number' ? value : null} /></dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
};
