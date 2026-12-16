import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useCompSets } from '../hooks/useCompSets';
import { useRoomAvailability } from '../hooks/useRoomAvailability';
import { useHousrRatings } from '../hooks/useRatings';
import { useStayDate } from '../hooks/stayDateContext';
import { usePropertyFilter } from '../hooks/propertyFilterContext';
import { embedConfig } from '../lib/embed';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { NearbyPill, PropertyBoard, RatingLine, Stars } from '../components/home/PropertyBoard';
import { CompetitorDetail, PropertyPriceDetail } from '../components/simple/Details';
import { HOME_SITES, buildHomeRows, nameList, rangeText, summarize, type HomeRow } from '../lib/homeBoard';
import type { PriceCell } from '../lib/simpleView';
import type { Competitor } from '../lib/compAnalytics';
import type { PageId } from '../lib/pageMeta';
import { formatINR } from '../lib/format';
import { formatDay, formatShortDay, relativeDayLabel } from '../lib/stayDate';
import { formatInr } from '../lib/roomAvailability';

/** One price in the list: the lowest of the three is green; anything that is not a price is small and grey. */
const ListPrice: React.FC<{ cell: PriceCell; low: boolean }> = ({ cell, low }) => {
  if (cell.kind === 'price') return <span className="hb-pc" data-low={low || undefined}>{formatINR(cell.amount)}</span>;
  if (cell.kind === 'range') return <span className="hb-pc hb-pc-na" title="Estimated from the MakeMyTrip price">{rangeText(cell)}</span>;
  return <span className="hb-pc hb-pc-na">{cell.kind === 'sold_out' ? 'Sold out' : cell.kind === 'not_listed' ? 'Not listed' : 'Not checked'}</span>;
};

const RoomsCell: React.FC<{ row: HomeRow }> = ({ row }) => {
  const rooms = row.rooms;
  if (!rooms) return <span className="hb-pc hb-pc-na">—</span>;
  const pct = rooms.total ? Math.round(((rooms.sold ?? 0) / rooms.total) * 100) : 0;
  return (
    <span className="hb-rm">
      <span className="hb-meter" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
      {/* A sold-out property still says how many rooms it sold, with the tag under the count. */}
      <span className="hb-rm-txt">
        {(rooms.sold != null || !row.soldOut) && <span className="hb-frac">{rooms.sold ?? '—'} <small>of {rooms.total ?? '—'}</small></span>}
        {row.soldOut && <span className="hb-pill hb-pill-full hb-pill-sm">Sold out</span>}
      </span>
    </span>
  );
};

/** ARR: the average price the rooms sold at (bookings sheet), with its night when it is from an earlier one. */
const ArrCell: React.FC<{ row: HomeRow; night: string }> = ({ row, night }) => {
  const rooms = row.rooms;
  if (!rooms || rooms.lastPrice == null) return <span className="hb-pc hb-pc-na">—</span>;
  const earlier = rooms.lastPriceNight && rooms.lastPriceNight !== night ? rooms.lastPriceNight : null;
  return (
    <span className="hb-arr">
      <span className="hb-pc">{formatInr(rooms.lastPrice)}</span>
      {earlier && <small>on {formatShortDay(earlier)}</small>}
    </span>
  );
};

type Opened = { kind: 'price' } | { kind: 'hotel'; competitor: Competitor };

/**
 * Home: everything about tonight on one page. Four tiles on top, one row per property (its price
 * on our website, MakeMyTrip and Goibibo, how it compares with nearby hotels, rooms sold, ARR), and
 * the chosen property's scoreboard on the right. Same numbers as the Prices, Competitors and
 * Reviews tables, which stay under "More".
 */
export const Home: React.FC<{ onOpenPage: (page: PageId) => void }> = ({ onOpenPage }) => {
  const { data: records, loading, error, retry } = usePricingRecords();
  const { data: properties } = useProperties();
  const comp = useCompSets();
  const rooms = useRoomAvailability();
  const ratingsOf = useHousrRatings();
  const stay = useStayDate();
  const filter = usePropertyFilter();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  // Inside the founder dashboard's frame the scoreboard is a sheet over the list (see home.css).
  const [embed] = useState(() => embedConfig().on);

  const all = useMemo(() => buildHomeRows({
    properties: properties.filter(p => filter.matches(p.name, p.city)),
    records,
    competitors: comp.competitors,
    rules: comp.rules,
    compPrices: comp.prices,
    rooms: rooms.loading || rooms.error ? null : rooms.data,
    ratingsOf,
    night: stay.night
  }), [properties, filter, records, comp.competitors, comp.rules, comp.prices, rooms.loading, rooms.error, rooms.data, ratingsOf, stay.night]);

  const summary = useMemo(() => summarize(all), [all]);
  const q = query.trim().toLowerCase();
  const rows = q ? all.filter(r => `${r.property.name} ${r.property.city}`.toLowerCase().includes(q)) : all;
  const selected = rows.find(r => r.property.name === chosen) ?? rows[0] ?? null;

  const choose = (name: string) => { setChosen(name); setPhoneOpen(true); };
  const sheetOpen = embed && phoneOpen && selected != null;

  // The sheet: Escape closes it, and Close gets the focus when it opens.
  useEffect(() => {
    if (!sheetOpen) return;
    document.querySelector<HTMLElement>('.hb-detail .hb-back')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPhoneOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen]);
  const pct = summary.rooms?.total ? Math.round((summary.rooms.sold / summary.rooms.total) * 100) : 0;
  const title = relativeDayLabel(stay.night, stay.today) || formatDay(stay.night);

  return (
    <div className="hb-main" data-phone-open={phoneOpen || undefined}>
      <div className="hb-master">
        <header className="hb-pagehead">
          <div>
            <p className="hb-crumb">{formatDay(stay.night)} · {filter.city ?? 'All cities'} · {all.length} {all.length === 1 ? 'property' : 'properties'}</p>
            <h1>{title}</h1>
          </div>
          <label className="hb-search">
            <Search aria-hidden="true" size={16} />
            <input type="search" placeholder="Search a property" aria-label="Search a property" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
        </header>

        {error && (
          <div className="simple-alert" role="alert">
            Could not load prices. <button type="button" className="chip" onClick={() => void retry()}>Try again</button>
          </div>
        )}
        {comp.error && (
          <div className="simple-alert" role="alert">
            Could not load all competitor prices. <button type="button" className="chip" onClick={() => void comp.reload()}>Try again</button>
          </div>
        )}

        <section className="hb-kpis" aria-label="Tonight in numbers">
          <div className="hb-kpi">
            <p className="hb-k-l">Our website is cheapest</p>
            <p className="hb-k-v">{summary.website.yes}<small>of {summary.website.of}</small></p>
            {summary.website.not.length > 0 && (
              <p className="hb-k-x"><span><i aria-hidden="true" />Not cheapest:</span><b>{nameList(summary.website.not)}</b></p>
            )}
          </div>
          <div className="hb-kpi">
            <p className="hb-k-l">Cheaper than nearby hotels</p>
            <p className="hb-k-v">{summary.nearby.yes}<small>of {summary.nearby.of}</small></p>
            {summary.nearby.not.length > 0 && (
              <p className="hb-k-x"><span><i aria-hidden="true" data-tone="bad" />Not cheapest:</span><b>{nameList(summary.nearby.not)}</b></p>
            )}
          </div>
          <div className="hb-kpi">
            <p className="hb-k-l">Rooms sold</p>
            {summary.rooms ? (
              <>
                <p className="hb-k-v">{summary.rooms.sold}<small>of {summary.rooms.total}</small></p>
                <span className="hb-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                <p className="hb-k-x hb-k-one">{pct}% sold · {summary.rooms.empty} empty</p>
                {summary.rooms.soldOut.length > 0 && (
                  <p className="hb-k-x hb-k-one"><span><i aria-hidden="true" data-tone="full" />Sold out:</span><b>{nameList(summary.rooms.soldOut, 3)}</b></p>
                )}
              </>
            ) : (
              <p className="hb-k-v hb-k-none">{rooms.loading ? '…' : '—'}</p>
            )}
          </div>
          <div className="hb-kpi">
            <p className="hb-k-l">Guest rating</p>
            <p className="hb-k-v">{summary.rating != null ? summary.rating.toFixed(1) : '—'}<small>out of 5</small></p>
            <Stars value={summary.rating} />
          </div>
        </section>

        <section className="hb-list" aria-label="Properties">
          <div className="hb-lh" aria-hidden="true">
            <span>Property</span>
            {HOME_SITES.map(s => <span key={s.id} className="hb-r">{s.label}</span>)}
            <span>Vs nearby hotels</span>
            <span>Rooms sold</span>
            <span className="hb-r" title="ARR: the average price of the rooms sold">ARR</span>
          </div>
          {rows.map(row => (
            <button
              key={row.property.name}
              type="button"
              className="hb-row"
              aria-current={selected?.property.name === row.property.name ? 'true' : undefined}
              aria-label={`${row.property.name}: show details`}
              onClick={() => choose(row.property.name)}
            >
              <span className="hb-c-name">
                <PropertyPhoto name={row.property.name} variant="avatar" className="hb-avatar" />
                <span className="hb-nm">
                  <b>{row.property.name}</b>
                  <small>{row.property.city}</small>
                  <RatingLine ratings={row.ratings} />
                </span>
              </span>
              {HOME_SITES.map((s, i) => (
                <span key={s.id} className="hb-c-p" data-l={i === 0 ? 'Website' : s.label}>
                  <ListPrice cell={row.cells[i]} low={row.cells[i].kind === 'price' && row.cells[i].amount === row.cheapest} />
                </span>
              ))}
              <span className="hb-c-near"><NearbyPill status={row.nearby[0]} /></span>
              <span className="hb-c-rooms" data-l="Rooms"><RoomsCell row={row} /></span>
              <span className="hb-c-arr" data-l="ARR"><ArrCell row={row} night={stay.night} /></span>
            </button>
          ))}
          {!rows.length && (
            <p className="hb-empty">{loading && !records.length ? 'Loading prices…' : 'No properties to show.'}</p>
          )}
        </section>
        <p className="hb-legend">Price for 1 night, with taxes. Green = lowest of the three sites. Nearby hotels are compared on MakeMyTrip. ARR = average price of the rooms sold. Stars under the name = guest rating out of 5 on MakeMyTrip, Goibibo and Google.</p>
      </div>

      {sheetOpen && <button type="button" className="hb-scrim" aria-label="Close the property details" onClick={() => setPhoneOpen(false)} />}
      {selected && (
        <PropertyBoard
          row={selected}
          night={stay.night}
          roomsState={rooms.loading ? 'loading' : rooms.error ? 'error' : 'ready'}
          onBack={() => setPhoneOpen(false)}
          backLabel={embed ? 'Close' : 'Back'}
          onPriceDetails={() => setOpened({ kind: 'price' })}
          onHotel={competitor => setOpened({ kind: 'hotel', competitor })}
          onReviews={() => { filter.select({ name: selected.property.name, city: selected.property.city }); onOpenPage('reviews'); }}
        />
      )}

      {selected && opened?.kind === 'price' && (
        <PropertyPriceDetail name={selected.property.name} city={selected.property.city} records={records} property={selected.property} onClose={() => setOpened(null)} />
      )}
      {selected && opened?.kind === 'hotel' && (
        <CompetitorDetail competitor={opened.competitor} ourProperty={selected.property.name} prices={comp.prices} onClose={() => setOpened(null)} />
      )}
    </div>
  );
};
