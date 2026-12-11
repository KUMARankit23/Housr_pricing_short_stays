import { formatInr, type DayBooking } from '../../lib/shortStayBookings';
import { formatDay } from '../../lib/stayDate';

/**
 * Our own rooms for the chosen night, inside a property card on the Competitors tab:
 * total rooms, sold, empty and the average price, with a "Sold out" tag when nothing is empty.
 */
export function RoomsBand({ b, night }: { b: DayBooking | null; night: string }) {
  if (!b) {
    return <p className="rooms-band rooms-band-empty">Our rooms on {formatDay(night)}: not in the bookings sheet</p>;
  }
  const figures = [
    { label: 'Total rooms', value: b.total == null ? '—' : String(b.total) },
    { label: 'Sold', value: String(b.sold) },
    { label: 'Empty', value: b.empty == null ? '—' : String(b.empty) },
    { label: 'Average price', value: formatInr(b.arr) }
  ];
  return (
    <div className="rooms-band" data-soldout={b.soldOut || undefined} role="group" aria-label={`Our rooms on ${formatDay(night)}`}>
      <p className="rooms-band-title">
        Our rooms on {formatDay(night)}
        {b.soldOut && <span className="rooms-soldout">Sold out</span>}
      </p>
      <dl className="rooms-band-figures">
        {figures.map(f => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
