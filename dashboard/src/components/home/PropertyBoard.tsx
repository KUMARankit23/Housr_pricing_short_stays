import { useState } from 'react';
import { Check, ChevronLeft, MapPin } from 'lucide-react';
import { PropertyPhoto } from '../brand/PropertyPhoto';
import { CellNote } from '../simple/PriceTag';
import { HOME_SITES, NEARBY_SITES, rangeText, type HomeRow, type NearbySite, type NearbyStatus } from '../../lib/homeBoard';
import { type PriceCell } from '../../lib/simpleView';
import { cellLink } from '../../lib/siteEstimate';
import { RATING_SITES } from '../../lib/ratings';
import { formatInr } from '../../lib/roomAvailability';
import { formatINR } from '../../lib/format';
import { formatDay } from '../../lib/stayDate';
import type { Competitor } from '../../lib/compAnalytics';

/** Five stars, filled up to the rating. */
export const Stars: React.FC<{ value: number | null }> = ({ value }) => (
  <span className="hb-stars" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(5, value ?? 0)) * 20}%` }} /></span>
);

/** "We are cheapest" / "2 hotels cheaper" / "Not checked". */
export const NearbyPill: React.FC<{ status: NearbyStatus }> = ({ status }) => {
  if (status.kind === 'none') return <span className="hb-pill">No hotels set</span>;
  if (status.kind === 'unknown') return <span className="hb-pill">Not checked</span>;
  if (status.kind === 'cheapest') return <span className="hb-pill hb-pill-good"><i aria-hidden="true" />We are cheapest</span>;
  return <span className="hb-pill hb-pill-bad"><i aria-hidden="true" />{status.count} {status.count === 1 ? 'hotel' : 'hotels'} cheaper</span>;
};

interface LadderLine {
  key: string;
  name: string;
  us: boolean;
  cell: PriceCell;
  from: string | null;
  competitor?: Competitor;
}

interface PropertyBoardProps {
  row: HomeRow;
  night: string;
  /** Rooms come from the bookings sheet: still loading, or could not be read. */
  roomsState: 'ready' | 'loading' | 'error';
  /** On phones the board covers the screen; this closes it. */
  onBack: () => void;
  onPriceDetails: () => void;
  onHotel: (competitor: Competitor) => void;
  onReviews: () => void;
}

/** The right-hand scoreboard of one property: its three prices, nearby hotels, rooms and guest rating. */
export const PropertyBoard: React.FC<PropertyBoardProps> = ({ row, night, roomsState, onBack, onPriceDetails, onHotel, onReviews }) => {
  const [site, setSite] = useState<NearbySite>(0);
  const { property, cells, cheapest, cheapestSite, rooms } = row;

  const ours = row.ours[site];
  const lines: LadderLine[] = [
    { key: 'us', name: `Housr on ${NEARBY_SITES[site].label}`, us: true, cell: ours, from: null },
    ...row.hotels.map(h => ({ key: h.competitor.compId, name: h.competitor.competitor, us: false, cell: h.cells[site], from: h.from[site], competitor: h.competitor }))
  ];
  // Tonight's real prices first, cheapest on top; everything else keeps its order below.
  const isPriced = (l: LadderLine) => l.cell.kind === 'price' && !l.from;
  const amount = (l: LadderLine) => (l.cell.kind === 'price' ? l.cell.amount : 0);
  const priced = lines.filter(isPriced).sort((a, b) => amount(a) - amount(b) || Number(b.us) - Number(a.us));
  const rest = lines.filter(l => !isPriced(l) && !l.us);
  // Our own row always shows: in its place by price, or on top when we have no price that night.
  const ordered = isPriced(lines[0]) ? [...priced, ...rest] : [lines[0], ...priced, ...rest];
  const rankOf = new Map(priced.map((l, i) => [l.key, i + 1]));
  const top = Math.max(1, ...priced.map(amount));
  const status = row.nearby[site];
  const pct = rooms?.total ? Math.round(((rooms.sold ?? 0) / rooms.total) * 100) : null;
  const priceNote = rooms?.lastPriceNight && rooms.lastPriceNight !== night ? `on ${formatDay(rooms.lastPriceNight)}` : null;

  return (
    <section className="hb-detail" aria-label={`${property.name}: prices, nearby hotels, rooms and guest rating`}>
      <div className="hb-hero">
        <PropertyPhoto name={property.name} className="hb-hero-photo" />
        <button type="button" className="hb-back" onClick={onBack}><ChevronLeft aria-hidden="true" size={16} />Back</button>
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
                  {cell.kind === 'price' ? formatINR(cell.amount) : cell.kind === 'range' ? rangeText(cell) : cell.kind === 'sold_out' ? 'Sold out' : 'Not checked'}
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
          <div className="hb-seg" role="group" aria-label="Compare on">
            {NEARBY_SITES.map((s, i) => (
              <button key={s.id} type="button" aria-pressed={site === i} onClick={() => setSite(i as NearbySite)}>{s.label}</button>
            ))}
          </div>
        </div>
        {row.hotels.length === 0 ? (
          <p className="hb-empty-note">No nearby hotels added yet.</p>
        ) : (
          <ol className="hb-ladder">
            {ordered.map(line => {
              const rank = rankOf.get(line.key);
              const ranked = rank != null;
              const diff = ranked && !line.us && ours.kind === 'price' ? amount(line) - ours.amount : null;
              const beaten = line.us && status.kind === 'cheaper';
              const body = (
                <>
                  <span className="hb-rk">{rank ?? '–'}</span>
                  <span className="hb-hn" title={line.name}>{line.name}</span>
                  {ranked ? (
                    <>
                      <span className="hb-tr" aria-hidden="true"><i style={{ width: `${Math.round((amount(line) / top) * 100)}%` }} /></span>
                      <span className="hb-pr">{formatINR(amount(line))}</span>
                      <span className="hb-df" data-less={(diff ?? 0) < 0 || undefined}>
                        {diff == null ? '' : diff === 0 ? 'same' : diff > 0 ? `${formatINR(diff)} more` : `${formatINR(-diff)} cheaper`}
                      </span>
                    </>
                  ) : (
                    <span className="hb-st">
                      {line.cell.kind === 'price' ? <>{formatINR(line.cell.amount)} <small>on {formatDay(line.from!)}</small></>
                        : line.cell.kind === 'range' ? <>{rangeText(line.cell)} <small>estimate</small></>
                          : line.cell.kind === 'sold_out' ? <span className="hb-pill hb-pill-sm">Sold out{line.from ? ` on ${formatDay(line.from)}` : ''}</span>
                            : <small>Not checked</small>}
                    </span>
                  )}
                </>
              );
              return (
                <li key={line.key}>
                  {line.competitor ? (
                    <button type="button" className="hb-lr" data-off={!ranked || undefined} onClick={() => onHotel(line.competitor!)} aria-label={`${line.name}: see more`}>{body}</button>
                  ) : (
                    <div className="hb-lr hb-lr-us" data-beaten={beaten || undefined} data-na={!ranked || undefined}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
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
