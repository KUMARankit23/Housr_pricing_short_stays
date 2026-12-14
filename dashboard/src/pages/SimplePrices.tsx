import { useMemo, useState } from 'react';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { usePropertyFilter } from '../hooks/propertyFilterContext';
import { StayDateBar } from '../components/filters/StayDateBar';
import { CellNote, PriceTag, RowOpen } from '../components/simple/PriceTag';
import { PropertyPriceDetail } from '../components/simple/Details';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { SiteRatings } from '../components/simple/SiteRatings';
import { useHousrRatings } from '../hooks/useRatings';
import { cellOf, cellText, cheapestOf, latestPropertyRows, listedOr, soldOutLikeWebsite } from '../lib/simpleView';
import { cellLink, goibiboOrEstimate, goibiboRanges, propertyUrl, rangeFor } from '../lib/siteEstimate';
import { byPortfolioOrder } from '../lib/portfolio';

const SITES = [
  { id: 'housr', label: 'Our site' },
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;


/** Tab 1: one row per property, its price on our site, MakeMyTrip and Goibibo. Click a row for more. */
export const SimplePrices: React.FC = () => {
  const { data: records, loading, error, retry } = usePricingRecords();
  const { data: properties } = useProperties();
  const starsOf = useHousrRatings();
  const stay = useStayDate();
  const filter = usePropertyFilter();
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    const latest = latestPropertyRows(records, stay.night);
    const ranges = goibiboRanges(records.map(r => ({ ...r, key: r.property.trim().toLowerCase() })), stay.night);
    // Our properties (the loaders keep only the dashboard's 15), in the agreed order.
    return [...properties]
      .filter(p => filter.matches(p.name, p.city))
      .sort((a, b) => byPortfolioOrder(a.name, b.name))
      .map(p => {
        const key = p.name.trim().toLowerCase();
        const cells = SITES.map(s => cellOf(latest.get(`${key}|${s.id}`)));
        // Goibibo not read tonight: a range from MakeMyTrip, or sold out per MakeMyTrip.
        cells[2] = goibiboOrEstimate(cells[2], cells[1], rangeFor(ranges, key));
        SITES.forEach((s, i) => { cells[i] = soldOutLikeWebsite(listedOr(cells[i], propertyUrl(p, s.id), !!p.housrUrl), cells[0]); });
        return { property: p, cells, cheapest: cheapestOf(cells) };
      });
  }, [records, properties, stay.night, filter]);

  const opened = rows.find(r => r.property.name === open)?.property;

  return (
    <div className="simple-page">
      <StayDateBar records={records} loading={loading} nightOnly />
      <p className="simple-note">Price for 1 night, with taxes. Green = the cheapest place to book. Sold out shows where and when it was seen (click to check). Goibibo is read once a week per property; other nights "≈ ₹low–high" is estimated from MakeMyTrip. Click a property to see more.</p>

      {error && (
        <div className="simple-alert" role="alert">
          Could not load prices. <button type="button" className="chip" onClick={() => void retry()}>Try again</button>
        </div>
      )}
      {loading && !records.length ? (
        <p className="simple-note" aria-busy="true">Loading prices…</p>
      ) : (
        <div className="simple-table-wrap">
          <table className="simple-table simple-table-clickable">
            <caption className="sr-only">Price for one night at each property</caption>
            <thead>
              <tr>
                <th scope="col">Property</th>
                {SITES.map(s => <th key={s.id} scope="col" className="num">{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.property.name}>
                  <th scope="row">
                    <RowOpen label={`${row.property.name}: see more`} onOpen={() => setOpen(row.property.name)}>
                      <span className="simple-prop">
                        <PropertyPhoto name={row.property.name} variant="avatar" className="h-10 w-10 rounded-xl" />
                        <span>
                          <span className="simple-prop-name">{row.property.name}</span>
                          <span className="simple-prop-city">{row.property.city}</span>
                          <SiteRatings ratings={starsOf(row.property.name)} />
                        </span>
                      </span>
                    </RowOpen>
                  </th>
                  {row.cells.map((cell, i) => (
                    <td key={SITES[i].id} className="num" data-label={SITES[i].label}>
                      <PriceTag
                        text={cellText(cell)}
                        cheapest={cell.kind === 'price' && cell.amount === row.cheapest}
                        muted={cell.kind !== 'price'}
                      />
                      <CellNote cell={cell} link={cellLink(cell, SITES[i].id, row.property, stay.night)} />
                    </td>
                  ))}
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={4} className="simple-empty">No properties to show.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {opened && (
        <PropertyPriceDetail name={opened.name} city={opened.city} records={records} property={opened} onClose={() => setOpen(null)} />
      )}
    </div>
  );
};
