import { Fragment, useMemo } from 'react';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { captureMs } from '../lib/compAnalytics';
import { FORECAST_SITES, forecastCells, forecastNights, type ForecastCell } from '../lib/forecast';
import { formatINR } from '../lib/format';
import { byPortfolioOrder } from '../lib/portfolio';
import { propertyUrl } from '../lib/siteEstimate';
import { formatDay, formatShortDay, todayIST } from '../lib/stayDate';

const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

/** When a price was read: "2:05 pm" today, "20 Dec" before that. */
function checkedAt(at: string | null, today: string): string | null {
  const ms = at ? captureMs(at) : null;
  if (ms == null) return null;
  const day = todayIST(new Date(ms));
  return day === today ? clock.format(ms) : formatShortDay(day);
}

function textOf({ cell, at }: ForecastCell, listed: boolean): string {
  if (cell.kind === 'price') return formatINR(cell.amount);
  if (cell.kind === 'sold_out') return 'Sold out';
  if (at) return 'No price';
  return listed ? 'Not checked' : 'Not listed';
}

/** Our own properties for the next 10 nights: one row per website, one column per night. */
export const Forecast: React.FC = () => {
  const { data: records, loading, error, retry } = usePricingRecords();
  const { data: properties } = useProperties();
  const { today } = useStayDate();

  const nights = useMemo(() => forecastNights(today), [today]);
  const rows = useMemo(() => {
    const cellsOf = forecastCells(records, nights);
    return [...properties]
      .sort((a, b) => byPortfolioOrder(a.name, b.name))
      .map(property => ({
        property,
        sites: FORECAST_SITES.map(site => ({ ...site, listed: !!propertyUrl(property, site.id), cells: cellsOf(property.name, site.id) }))
      }));
  }, [records, properties, nights]);

  return (
    <div className="simple-page forecast-page">
      <p className="simple-note">
        Prices on sale now for the next {nights.length} nights, for 1 night with taxes. Green = the cheapest website that night.
        The small text is when the price was checked. "Not checked" = that night has not been fetched yet.
      </p>

      {error && (
        <div className="simple-alert" role="alert">
          Could not load prices. <button type="button" className="chip" onClick={() => void retry()}>Try again</button>
        </div>
      )}
      {loading && !records.length ? (
        <p className="simple-note" aria-busy="true">Loading prices…</p>
      ) : (
        <div className="forecast-wrap" role="region" aria-label="Prices for the next nights" tabIndex={0}>
          <table className="forecast-table">
            <caption className="sr-only">Our prices for the next {nights.length} nights on each website</caption>
            <thead>
              <tr>
                <th scope="col" className="forecast-site">Website</th>
                {nights.map(night => <th key={night} scope="col">{formatDay(night)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ property, sites }) => (
                <Fragment key={property.name}>
                  <tr className="forecast-prop">
                    <th scope="rowgroup" colSpan={nights.length + 1}>
                      <span>{property.name} <small>{property.city}</small></span>
                    </th>
                  </tr>
                  {sites.map(site => (
                    <tr key={site.id}>
                      <th scope="row" className="forecast-site">{site.label}</th>
                      {site.cells.map(c => {
                        const when = checkedAt(c.at, today);
                        return (
                          <td key={c.night} data-kind={c.cell.kind} data-cheapest={c.cheapest || undefined}>
                            <b>{textOf(c, site.listed)}</b>
                            {c.cheapest && <span className="sr-only"> Cheapest</span>}
                            {when && <small>{when}</small>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
              {!rows.length && <tr><td colSpan={nights.length + 1} className="simple-empty">No properties to show.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
