import { useMemo, useState } from 'react';
import { useCompSets } from '../hooks/useCompSets';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { StayDateBar } from '../components/filters/StayDateBar';
import { PriceTag, RowOpen } from '../components/simple/PriceTag';
import { CompetitorDetail, PropertyPriceDetail } from '../components/simple/Details';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { SiteRatings } from '../components/simple/SiteRatings';
import { useHousrRatings } from '../hooks/useRatings';
import { compRatingIndex } from '../lib/ratings';
import { cellOf, cheapestOf, lastKnownCompRows, latestCompRows, latestPropertyRows, type PriceCell } from '../lib/simpleView';
import { checkinDay, formatDay } from '../lib/stayDate';
import { byPortfolioOrder } from '../lib/portfolio';
import type { Competitor } from '../lib/compAnalytics';
import { cellText } from './SimplePrices';
import { useRoomAvailability } from '../hooks/useRoomAvailability';
import { roomsFor } from '../lib/roomAvailability';
import { RoomsBand } from '../components/compsets/HousrBookings';

const SITES = [
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;

/** `from[i]`: the earlier night cell i comes from, when the hotel was not read for the chosen night. */
interface Line { key: string; name: string; competitor?: Competitor; cells: PriceCell[]; from?: (string | null)[] }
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
    // Competitors are read in rotation (half of the comp sets per run, MakeMyTrip only): a hotel
    // not read for this night shows its last reading, greyed, with the night it is from.
    const earlier = lastKnownCompRows(prices, stay.night);
    const own = latestPropertyRows(records, stay.night);
    return [...rules]
      .sort((a, b) => byPortfolioOrder(a.housrProperty, b.housrProperty))
      .map(rule => {
        const us: Line = {
          key: 'us', name: rule.housrProperty,
          cells: SITES.map(s => cellOf(own.get(`${rule.housrProperty.trim().toLowerCase()}|${s.id}`)))
        };
        const others: Line[] = competitors
          .filter(c => c.compSetId === rule.compSetId && c.isActive)
          .map(c => {
            const from: (string | null)[] = [];
            const cells = SITES.map(s => {
              const now = cellOf(comp.get(`${c.compId}|${s.id}`));
              const old = now.kind === 'none' ? earlier.get(`${c.compId}|${s.id}`) : undefined;
              const cell = old ? cellOf(old) : now;
              from.push(old && cell.kind !== 'none' ? checkinDay(old.checkin) : null);
              return cell;
            });
            return { key: c.compId, name: c.competitor, competitor: c, cells, from };
          });
        const lines = [us, ...others];
        // Only prices for the chosen night compete for "cheapest"; an older reading never does.
        const cheapest = SITES.map((_, i) => cheapestOf(lines.map(l => (l.from?.[i] ? { kind: 'none' as const } : l.cells[i]))));
        return { property: rule.housrProperty, lines, cheapest };
      });
  }, [competitors, rules, prices, records, stay.night]);

  // The date strip marks nights that have our prices or competitor prices.
  const dated = useMemo(() => [...records, ...prices], [records, prices]);
  const propertyOf = (name: string) => properties.find(p => p.name.trim().toLowerCase() === name.trim().toLowerCase());

  return (
    <div className="simple-page">
      <StayDateBar records={dated} loading={loading} nightOnly />
      <p className="simple-note">Price for 1 night, with taxes, on the same website. Our property is on top. Green = cheapest in that column. A grey price with a date is the hotel's last reading (nearby hotels are read every second day, on MakeMyTrip). Click a hotel to see more. Our rooms (total, available, sold, ARR) come from the bookings sheet{rooms.checkedAt ? `, checked ${rooms.checkedAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}` : ''}.</p>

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
                    {line.cells.map((cell, i) => (
                      <td key={SITES[i].id} className="num" data-label={SITES[i].label}>
                        <PriceTag
                          text={cellText(cell)}
                          cheapest={cell.kind === 'price' && !line.from?.[i] && cell.amount === card.cheapest[i]}
                          muted={cell.kind !== 'price' || !!line.from?.[i]}
                        />
                        {line.from?.[i] && <span className="price-from">from {formatDay(line.from[i]!)}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                {card.lines.length === 1 && (
                  <tr><td colSpan={3} className="simple-empty">No nearby hotels added yet.</td></tr>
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
