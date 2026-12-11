import { formatDay } from '../../lib/stayDate';
import { formatInr, type RoomsNight } from '../../lib/roomAvailability';

/**
 * Our rooms for the chosen night, inside a property card on the Competitors tab (bookings sheet):
 * total, available, sold and the average price they last sold at. "Sold out" when none is available.
 */
export function RoomsBand({ rooms, night }: { rooms: RoomsNight | null; night: string }) {
  if (!rooms) {
    return <p className="rooms-band rooms-band-empty">Our rooms on {formatDay(night)}: not in the bookings sheet</p>;
  }
  const soldOut = rooms.available === 0;
  const priceNote = rooms.lastPriceNight && rooms.lastPriceNight !== night ? `on ${formatDay(rooms.lastPriceNight)}` : null;
  const figures = [
    { label: 'Total', value: rooms.total == null ? '—' : String(rooms.total) },
    { label: 'Available', value: rooms.available == null ? '—' : String(rooms.available) },
    { label: 'Sold', value: rooms.sold == null ? '—' : String(rooms.sold) },
    { label: 'Last sold at', value: formatInr(rooms.lastPrice), note: priceNote }
  ];
  return (
    <div className="rooms-band" data-soldout={soldOut || undefined} role="group" aria-label={`Our rooms on ${formatDay(night)}`}>
      <p className="rooms-band-title">
        Our rooms on {formatDay(night)}
        {soldOut && <span className="rooms-soldout">Sold out</span>}
      </p>
      <dl className="rooms-band-figures">
        {figures.map(f => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
            {f.note && <dd className="rooms-band-note">{f.note}</dd>}
          </div>
        ))}
      </dl>
    </div>
  );
}
