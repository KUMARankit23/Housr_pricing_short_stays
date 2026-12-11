import { formatDay } from '../../lib/stayDate';

/**
 * Our rooms still empty for the chosen night, inside a property card on the Competitors tab
 * (bookings sheet, "Daily Availability SS Rooms"). "Sold out" when none is left.
 */
export function RoomsBand({ available, night }: { available: number | null; night: string }) {
  if (available == null) {
    return <p className="rooms-band rooms-band-empty">Rooms available on {formatDay(night)}: not in the availability sheet</p>;
  }
  const soldOut = available === 0;
  return (
    <div className="rooms-band" data-soldout={soldOut || undefined} role="group" aria-label={`Our rooms on ${formatDay(night)}`}>
      <p className="rooms-band-title">
        <span>Rooms available on {formatDay(night)}: <strong className="rooms-band-count">{available}</strong></span>
        {soldOut && <span className="rooms-soldout">Sold out</span>}
      </p>
    </div>
  );
}
