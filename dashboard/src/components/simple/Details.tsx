/**
 * What opens when you click a property or hotel on the three simple tabs.
 * Prices → the price broken into parts, the last 7 nights, website links.
 * Competitors → the hotel's prices, stars, why we compare with it, the last 7 nights.
 * Reviews → stars on each site, how they changed, and what guests wrote.
 */
import { useMemo } from 'react';
import { Star } from 'lucide-react';
import { DetailPanel, DetailSection, OpenLinks } from './DetailPanel';
import { SiteRatings } from './SiteRatings';
import { useHousrRatings } from '../../hooks/useRatings';
import { compRatingIndex } from '../../lib/ratings';
import { useStayDate } from '../../hooks/stayDateContext';
import type { PricingRecord } from '../../types/pricing';
import type { CompPrice, Competitor } from '../../lib/compAnalytics';
import type { RatingPoint, ReviewLogRow } from '../../lib/reviewAnalytics';
import type { PropertyView } from '../../hooks/usePricingRecords';
import { asOfDay, cellOf, lastNights, latestCompRows, latestPropertyRows, type PriceCell } from '../../lib/simpleView';
import { formatDay, formatShortDay, formatStayNight } from '../../lib/stayDate';
import { formatCaptureDate, formatINR, formatNumber } from '../../lib/format';

const cellText = (c: PriceCell) => (c.kind === 'price' ? formatINR(c.amount) : c.kind === 'sold_out' ? 'Sold out' : '—');
const money = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) && n !== 0 ? formatINR(n) : '—');

interface BreakdownRow {
  listed?: number | null;
  afterDiscount?: number | null;
  couponAmount?: number | null;
  taxes?: number | null;
  final?: number | null;
  soldOut: boolean | string;
  capturedAt: string;
}

/** Sites side by side; rows: room price → after discount → coupon → taxes → total. */
const PriceBreakdown: React.FC<{ columns: { label: string; row?: BreakdownRow }[]; withCoupon?: boolean }> = ({ columns, withCoupon = false }) => {
  const lines: { label: string; get: (r: BreakdownRow) => string; strong?: boolean }[] = [
    { label: 'Room price', get: r => money(r.listed) },
    { label: 'After discount', get: r => money(r.afterDiscount) },
    ...(withCoupon ? [{ label: 'Coupon off', get: (r: BreakdownRow) => (r.couponAmount ? `− ${formatINR(r.couponAmount)}` : '—') }] : []),
    { label: 'Taxes', get: r => money(r.taxes) },
    { label: 'Total for 1 night', get: r => cellText(cellOf(r)), strong: true }
  ];
  return (
    <div className="overflow-x-auto">
      <table className="detail-table">
        <thead>
          <tr><th scope="col"><span className="sr-only">Part of the price</span></th>{columns.map(c => <th key={c.label} scope="col" className="num">{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {lines.map(line => (
            <tr key={line.label} data-strong={line.strong || undefined}>
              <th scope="row">{line.label}</th>
              {columns.map(c => (
                <td key={c.label} className="num">
                  {!c.row ? '—' : (cellOf(c.row).kind === 'sold_out' && !line.strong) ? '' : line.get(c.row)}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row">Checked</th>
            {columns.map(c => <td key={c.label} className="num detail-muted">{c.row ? formatCaptureDate(c.row.capturedAt) : 'Not yet'}</td>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
};

/** One line per night (newest first); click a night to show it everywhere. */
const NightHistory: React.FC<{ sites: string[]; cellsFor: (night: string) => PriceCell[] }> = ({ sites, cellsFor }) => {
  const stay = useStayDate();
  return (
    <div className="overflow-x-auto">
      <table className="detail-table">
        <thead>
          <tr><th scope="col">Night</th>{sites.map(s => <th key={s} scope="col" className="num">{s}</th>)}</tr>
        </thead>
        <tbody>
          {lastNights(stay.night).map(night => (
            <tr key={night} data-current={night === stay.night || undefined}>
              <th scope="row">
                <button type="button" className="detail-link" onClick={() => stay.setNight(night)} aria-current={night === stay.night ? 'date' : undefined}>
                  {formatShortDay(night)}
                </button>
              </th>
              {cellsFor(night).map((cell, i) => <td key={sites[i]} className="num">{cellText(cell)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// ---------------------------------------------------------------------------

const OWN_SITES = [
  { id: 'housr', label: 'Our site' },
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;

/** Prices tab (and the "Us" row on Competitors): one Housr property. */
export const PropertyPriceDetail: React.FC<{
  name: string;
  city: string;
  records: PricingRecord[];
  property?: PropertyView;
  onClose: () => void;
}> = ({ name, city, records, property, onClose }) => {
  const stay = useStayDate();
  const key = name.trim().toLowerCase();
  const mine = useMemo(() => records.filter(r => r.property.trim().toLowerCase() === key), [records, key]);
  const tonight = latestPropertyRows(mine, stay.night);
  const toRow = (r?: PricingRecord): BreakdownRow | undefined => r && { ...r, soldOut: r.soldOut };
  const starsOf = useHousrRatings();

  return (
    <DetailPanel title={name} subtitle={`${city} · ${formatStayNight(stay.night)}`} extra={<SiteRatings ratings={starsOf(name)} />} photoOf={name} onClose={onClose}>
      <DetailSection title="How the price is made" note="What one night costs on each website, step by step.">
        <PriceBreakdown withCoupon columns={OWN_SITES.map(s => ({ label: s.label, row: toRow(tonight.get(`${key}|${s.id}`)) }))} />
      </DetailSection>
      <DetailSection title="Last 7 nights" note="Total for 1 night. Click a night to see it.">
        <NightHistory
          sites={OWN_SITES.map(s => s.label)}
          cellsFor={night => {
            const rows = latestPropertyRows(mine, night);
            return OWN_SITES.map(s => cellOf(rows.get(`${key}|${s.id}`)));
          }}
        />
      </DetailSection>
      <DetailSection title="See it on the website">
        <OpenLinks links={[
          { label: 'our site', url: property?.housrUrl },
          { label: 'MakeMyTrip', url: property?.mmtUrl },
          { label: 'Goibibo', url: property?.goibiboUrl }
        ]} />
      </DetailSection>
    </DetailPanel>
  );
};

const OTA_SITES = [
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;

/** Competitors tab: one nearby hotel. */
export const CompetitorDetail: React.FC<{
  competitor: Competitor;
  ourProperty: string;
  prices: CompPrice[];
  onClose: () => void;
}> = ({ competitor, ourProperty, prices, onClose }) => {
  const stay = useStayDate();
  const mine = useMemo(() => prices.filter(p => p.compId === competitor.compId), [prices, competitor.compId]);
  const tonight = latestCompRows(mine, stay.night);
  const rows = OTA_SITES.map(s => tonight.get(`${competitor.compId}|${s.id}`));
  const newest = [...mine].filter(p => p.rating != null).sort((a, b) => (a.capturedAt < b.capturedAt ? 1 : -1))[0];
  const rating = newest?.rating ?? competitor.baselineRating;
  const count = newest?.ratingsCount ?? competitor.baselineReviews;
  const place = [competitor.locality, competitor.city].filter(Boolean).join(', ');
  const stars = useMemo(() => compRatingIndex(mine).get(competitor.compId), [mine, competitor.compId]);

  return (
    <DetailPanel title={competitor.competitor} subtitle={`${place ? `${place} · ` : ''}near ${ourProperty}`} extra={<SiteRatings ratings={stars} />} onClose={onClose}>
      <DetailSection title="About this hotel">
        <dl className="detail-facts">
          {rating != null && (
            <div><dt>Guest stars</dt><dd><Star aria-hidden="true" size={14} className="stars-icon inline" /> {rating.toFixed(1)} / 5{count != null ? ` · ${formatNumber(count)} guests` : ''}</dd></div>
          )}
          {competitor.product && <div><dt>Type</dt><dd>{competitor.product}</dd></div>}
          {competitor.why && <div><dt>Why we compare</dt><dd>{competitor.why}</dd></div>}
        </dl>
      </DetailSection>
      <DetailSection title="How the price is made" note={formatStayNight(stay.night)}>
        <PriceBreakdown columns={OTA_SITES.map((s, i) => ({ label: s.label, row: rows[i] }))} />
      </DetailSection>
      <DetailSection title="Last 7 nights" note="Total for 1 night. Click a night to see it.">
        <NightHistory
          sites={OTA_SITES.map(s => s.label)}
          cellsFor={night => {
            const r = latestCompRows(mine, night);
            return OTA_SITES.map(s => cellOf(r.get(`${competitor.compId}|${s.id}`)));
          }}
        />
      </DetailSection>
      <DetailSection title="See it on the website">
        <OpenLinks links={[
          { label: 'MakeMyTrip', url: competitor.makemytripUrl },
          { label: 'Goibibo', url: competitor.goibiboUrl }
        ]} />
      </DetailSection>
    </DetailPanel>
  );
};

/** Reviews tab: one Housr property's stars and guest comments. */
export const ReviewDetail: React.FC<{
  name: string;
  city: string;
  history: RatingPoint[];
  log: ReviewLogRow[];
  property?: PropertyView;
  onClose: () => void;
}> = ({ name, city, history, log, property, onClose }) => {
  const stay = useStayDate();
  const key = name.trim().toLowerCase();
  const points = useMemo(() => history.filter(p => p.property.trim().toLowerCase() === key), [history, key]);
  const comments = useMemo(
    () => log
      .filter(r => r.property.trim().toLowerCase() === key && (r.firstSeen || '').slice(0, 10) <= stay.night)
      .sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : -1))
      .slice(0, 10),
    [log, key, stay.night]
  );
  const starsOn = (day: string, site: string) => asOfDay(points.filter(p => p.site === site), day);

  return (
    <DetailPanel title={name} subtitle={`${city} · stars on ${formatDay(stay.night)}`} photoOf={name} onClose={onClose}>
      <DetailSection title="Stars on each website">
        <dl className="detail-facts">
          {OTA_SITES.map(s => {
            const p = starsOn(stay.night, s.id);
            return (
              <div key={s.id}>
                <dt>{s.label}</dt>
                <dd>{p?.rating != null
                  ? <><Star aria-hidden="true" size={14} className="stars-icon inline" /> {p.rating.toFixed(1)} / 5{p.ratingsCount != null ? ` · ${formatNumber(p.ratingsCount)} guests` : ''}</>
                  : 'No stars saved yet'}</dd>
              </div>
            );
          })}
        </dl>
      </DetailSection>
      <DetailSection title="Last 7 days" note="Stars out of 5. Click a day to see it.">
        <div className="overflow-x-auto">
          <table className="detail-table">
            <thead><tr><th scope="col">Day</th>{OTA_SITES.map(s => <th key={s.id} scope="col" className="num">{s.label}</th>)}</tr></thead>
            <tbody>
              {lastNights(stay.night).map(day => (
                <tr key={day} data-current={day === stay.night || undefined}>
                  <th scope="row">
                    <button type="button" className="detail-link" onClick={() => stay.setNight(day)} aria-current={day === stay.night ? 'date' : undefined}>
                      {formatShortDay(day)}
                    </button>
                  </th>
                  {OTA_SITES.map(s => {
                    const p = starsOn(day, s.id);
                    return <td key={s.id} className="num">{p?.rating != null ? `★ ${p.rating.toFixed(1)}` : '—'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DetailSection>
      <DetailSection title="What guests wrote" note={comments.length ? `Newest first, up to ${formatDay(stay.night)}.` : undefined}>
        {comments.length ? (
          <ul className="detail-comments">
            {comments.map(c => (
              <li key={c.id}>
                <p className="detail-comment-head">
                  <span className="detail-comment-stars" aria-label={`${c.rating} out of 5 stars`}>★ {c.rating}</span>
                  <span>{c.title || 'Guest review'}</span>
                </p>
                {c.text && <p className="detail-comment-text">{c.text}</p>}
                <p className="detail-muted">
                  {[c.author, c.traveller, c.site === 'makemytrip' ? 'MakeMyTrip' : 'Goibibo', c.stayLabel].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        ) : <p className="detail-note">No guest comments saved yet.</p>}
      </DetailSection>
      <DetailSection title="See it on the website">
        <OpenLinks links={[
          { label: 'MakeMyTrip', url: property?.mmtUrl },
          { label: 'Goibibo', url: property?.goibiboUrl }
        ]} />
      </DetailSection>
    </DetailPanel>
  );
};
