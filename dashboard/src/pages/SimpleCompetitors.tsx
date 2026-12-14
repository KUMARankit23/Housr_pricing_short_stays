import { useMemo, useState } from 'react';
import { useCompSets } from '../hooks/useCompSets';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { StayDateBar } from '../components/filters/StayDateBar';
import { CellNote, PriceTag, RowOpen } from '../components/simple/PriceTag';
import { CompetitorDetail, PropertyPriceDetail } from '../components/simple/Details';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { SiteRatings } from '../components/simple/SiteRatings';
import { useHousrRatings } from '../hooks/useRatings';
import { compRatingIndex } from '../lib/ratings';
import { cellOf, cellText, cheapestOf, lastKnownCompRows, latestCompRows, latestPropertyRows, listedOr, soldOutLikeWebsite, type PriceCell } from '../lib/simpleView';
import { checkinDay, formatDay } from '../lib/stayDate';
import { byPortfolioOrder } from '../lib/portfolio';
import type { Competitor } from '../lib/compAnalytics';
import { datedUrl, goibiboOrEstimate, goibiboRanges, propertyUrl, rangeFor, type Reading } from '../lib/siteEstimate';
import { useRoomAvailability } from '../hooks/useRoomAvailability';
import { roomsFor } from '../lib/roomAvailability';
import { RoomsBand } from '../components/compsets/HousrBookings';

const SITES = [
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;

/** `from[i]`: the earlier night cell i comes from, when the hotel was not read for the chosen night. */
interface Line {
  key: string; name: string; competitor?: Competitor; cells: PriceCell[]; from?: (string | null)[]; links: (string | null)[];
  /** Our row only: our own website's price, and whether it is the lowest of our three sites. */
  website?: { cell: PriceCell; lowest: boolean };
}
type Opened = { kind: 'us'; property: string } | { kind: 'hotel'; competitor: Competitor; property: string };

/**
 * Tab 2: for each Housr property, our price and the nearby hotels' prices on MakeMyTrip and
 * Goibibo for the same night. Green = cheapest in that column. Click a hotel for more.
 * It also shows our rooms for that night from the bookings sheet: total, available, sold and the
 * ARR (average room rate), with a "Sold out" tag when none is available.
 */
export const SimpleCompetitors: React.FC = () => {
  const { competitors, rules, prices, loading, error, reload } = useCompSets();
  const { data: records } = usePricingRecords();
  const { data: properties } = useProperties();
  const stay = useStayDate();
  const [open, setOpen] = useState<Opened | null>(null);
  const rooms = useRoomAvailability();
  const showRooms = !rooms.loading && !rooms.error;
  // The latest stars, whatever night is picked.
  const starsOf = useHousrRatings();
  const compStars = useMemo(() => compRatingIndex(prices), [prices]);

  const cards = useMemo(() => {
    const comp = latestCompRows(prices, stay.night);
    // A hotel not read for this night (e.g. a block stopped the run) shows its last reading,
    // greyed, with the night it is from.
    const earlier = lastKnownCompRows(prices, stay.night);
    const own = latestPropertyRows(records, stay.night);
    // The usual Goibibo ÷ MakeMyTrip gap per hotel (ours and competitors), from real readings.
    const readings: Reading[] = [
      ...records.map(r => ({ ...r, key: `p:${r.property.trim().toLowerCase()}` })),
      ...prices.map(p => ({ ...p, key: `c:${p.compId}` }))
    ];
    const ranges = goibiboRanges(readings, stay.night);
    const linkFor = (cell: PriceCell, column: string, urlOf: (site: string) => string | null | undefined) =>
      cell.kind === 'sold_out' ? datedUrl(cell.site ?? column, urlOf(cell.site ?? column), stay.night) : null;
    return [...rules]
      .sort((a, b) => byPortfolioOrder(a.housrProperty, b.housrProperty))
      .map(rule => {
        const ourKey = rule.housrProperty.trim().toLowerCase();
        const ours = SITES.map(s => cellOf(own.get(`${ourKey}|${s.id}`)));
        ours[1] = goibiboOrEstimate(ours[1], ours[0], rangeFor(ranges, `p:${ourKey}`));
        const prop = properties.find(p => p.name.trim().toLowerCase() === ourKey);
        // Our links are known once the property (with its booking link) is loaded.
        const website = cellOf(own.get(`${ourKey}|housr`));
        SITES.forEach((s, i) => { ours[i] = soldOutLikeWebsite(listedOr(ours[i], propertyUrl(prop, s.id), !!prop?.housrUrl), website); });
        const otaLow = ours.flatMap(c => (c.kind === 'price' ? [c.amount] : []));
        const us: Line = {
          key: 'us', name: rule.housrProperty, cells: ours,
          links: ours.map((cell, i) => linkFor(cell, SITES[i].id, site => propertyUrl(prop, site))),
          website: { cell: website, lowest: website.kind === 'price' && otaLow.length > 0 && website.amount <= Math.min(...otaLow) }
        };
        const others: Line[] = competitors
          .filter(c => c.compSetId === rule.compSetId && c.isActive)
          .map(c => {
            const from: (string | null)[] = [];
            const tonight = SITES.map(s => cellOf(comp.get(`${c.compId}|${s.id}`)));
            // Goibibo not read tonight: estimated from tonight's MakeMyTrip (range or sold out).
            tonight[1] = goibiboOrEstimate(tonight[1], tonight[0], rangeFor(ranges, `c:${c.compId}`));
            const cells = SITES.map((s, i) => {
              const now = tonight[i];
              const old = now.kind === 'none' ? earlier.get(`${c.compId}|${s.id}`) : undefined;
              const cell = old ? cellOf(old) : now;
              from.push(old && cell.kind !== 'none' ? checkinDay(old.checkin) : null);
              return listedOr(cell, s.id === 'makemytrip' ? c.makemytripUrl : c.goibiboUrl);
            });
            const links = cells.map((cell, i) => linkFor(cell, SITES[i].id, site => (site === 'makemytrip' ? c.makemytripUrl : site === 'goibibo' ? c.goibiboUrl : null)));
            return { key: c.compId, name: c.competitor, competitor: c, cells, from, links };
          });
        const lines = [us, ...others];
        // Only prices for the chosen night compete for "cheapest"; an older reading never does.
        const cheapest = SITES.map((_, i) => cheapestOf(lines.map(l => (l.from?.[i] ? { kind: 'none' as const } : l.cells[i]))));
        return { property: rule.housrProperty, lines, cheapest };
      });
  }, [competitors, rules, prices, records, properties, stay.night]);

  // The date strip marks nights that have our prices or competitor prices.
  const dated = useMemo(() => [...records, ...prices], [records, prices]);
  const propertyOf = (name: string) => properties.find(p => p.name.trim().toLowerCase() === name.trim().toLowerCase());

  return (
    <div className="simple-page">
      <StayDateBar records={dated} loading={loading} nightOnly />
      <p className="simple-note">Price for 1 night, with taxes, on the same website. Our property is on top. Green = cheapest in that column. A grey price with a date is the hotel's last reading, when it was not read for this night. Sold out shows where and when it was seen (click to check). Goibibo "≈ ₹low–high" is estimated from that hotel's MakeMyTrip price and its usual Goibibo gap. Click a hotel to see more. Our rooms (total, available, sold, ARR) come from the bookings sheet{rooms.checkedAt ? `, checked ${rooms.checkedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : ''}.</p>

      {error && (
        <div className="simple-alert" role="alert">
          Could not load all competitor prices. <button type="button" className="chip" onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {loading && !cards.length && <p className="simple-note" aria-busy="true">Loading competitor prices…</p>}

      {rooms.error && <p className="simple-note">Our rooms could not be loaded from the bookings sheet. Prices below are not affected.</p>}

      <div className="simple-cards">
        {cards.map(card => (
          <section key={card.property} className="simple-card" aria-label={`${card.property} and nearby hotels`}>
            <h2 className="simple-card-title">
              <PropertyPhoto name={card.property} variant="avatar" className="h-10 w-10 rounded-xl" />
              <span>
                {card.property}
                <SiteRatings ratings={starsOf(card.property)} />
              </span>
            </h2>
            {showRooms && <RoomsBand rooms={roomsFor(rooms.data, card.property, stay.night)} night={stay.night} />}
            <table className="simple-table simple-table-compact simple-table-clickable">
              <thead>
                <tr>
                  <th scope="col">Hotel</th>
                  <th scope="col" className="num col-our-site">Our website</th>
                  {SITES.map(s => <th key={s.id} scope="col" className="num">{s.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {card.lines.map(line => (
                  <tr key={line.key} data-us={line.competitor ? undefined : true}>
                    <th scope="row">
                      <RowOpen
                        label={`${line.name}: see more`}
                        onOpen={() => setOpen(line.competitor
                          ? { kind: 'hotel', competitor: line.competitor, property: card.property }
                          : { kind: 'us', property: card.property })}
                      >
                        <span>
                          <span className="block">
                            {line.name}
                            {!line.competitor && <span className="us-flag">Us</span>}
                          </span>
                          <SiteRatings ratings={line.competitor ? compStars.get(line.competitor.compId) : starsOf(card.property)} />
                        </span>
                      </RowOpen>
                    </th>
                    {/* Our own website's price: our row only (hotels are compared on MakeMyTrip and Goibibo). */}
                    {line.website ? (
                      <td className="num col-our-site" data-label="Our website">
                        <PriceTag
                          text={cellText(line.website.cell)}
                          cheapest={line.website.lowest}
                          flag="Lowest of ours"
                          muted={line.website.cell.kind !== 'price'}
                        />
                      </td>
                    ) : (
                      <td className="num col-our-site" data-label="Our website"><span className="sr-only">Not applicable</span></td>
                    )}
                    {line.cells.map((cell, i) => (
                      <td key={SITES[i].id} className="num" data-label={SITES[i].label}>
                        <PriceTag
                          text={cellText(cell)}
                          cheapest={cell.kind === 'price' && !line.from?.[i] && cell.amount === card.cheapest[i]}
                          muted={cell.kind !== 'price' || !!line.from?.[i]}
                        />
                        {line.from?.[i] ? <span className="price-from">from {formatDay(line.from[i]!)}</span> : <CellNote cell={cell} link={line.links[i]} />}
                      </td>
                    ))}
                  </tr>
                ))}
                {card.lines.length === 1 && (
                  <tr><td colSpan={4} className="simple-empty">No nearby hotels added yet.</td></tr>
                )}
              </tbody>
            </table>
          </section>
        ))}
      </div>

      {open?.kind === 'hotel' && (
        <CompetitorDetail competitor={open.competitor} ourProperty={open.property} prices={prices} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'us' && (
        <PropertyPriceDetail
          name={open.property}
          city={propertyOf(open.property)?.city ?? ''}
          records={records}
          property={propertyOf(open.property)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
};
