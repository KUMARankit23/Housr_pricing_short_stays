import { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { useReviews } from '../hooks/useReviews';
import { useReviewHistory } from '../hooks/useReviewHistory';
import { useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { StayDateBar } from '../components/filters/StayDateBar';
import { RowOpen } from '../components/simple/PriceTag';
import { ReviewDetail } from '../components/simple/Details';
import { BetaNote } from '../components/ui/BetaBadge';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { byPortfolioOrder } from '../lib/portfolio';
import { asOfDay } from '../lib/simpleView';
import { formatNumber } from '../lib/format';

const SITES = [
  { id: 'makemytrip', label: 'MakeMyTrip' },
  { id: 'goibibo', label: 'Goibibo' }
] as const;

interface StarsValue { rating: number; count: number | null }

/** "★ 4.2 / 5" plus how many guests rated, or "—". */
const Stars: React.FC<{ value?: StarsValue }> = ({ value }) => {
  if (!value) return <span className="price-tag" data-muted><span className="price-tag-amount">—</span></span>;
  return (
    <span className="stars">
      <span className="stars-value">
        <Star aria-hidden="true" size={16} className="stars-icon" />
        {value.rating.toFixed(1)} <span className="stars-out">/ 5</span>
      </span>
      {value.count != null && <span className="stars-count">{formatNumber(value.count)} guests</span>}
    </span>
  );
};

/** Tab 3: each property's star rating on MakeMyTrip and Goibibo, on the chosen day. Click a row for comments. */
export const SimpleReviews: React.FC = () => {
  const { data: snapshots, error } = useReviews();
  const { history, log, loading } = useReviewHistory();
  const { data: properties } = useProperties();
  const stay = useStayDate();
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => {
    // Every property with stars (the loaders keep only the dashboard's 15), in the agreed order.
    const names = new Map<string, { name: string; city: string }>();
    for (const s of snapshots) names.set(s.property.trim().toLowerCase(), { name: s.property.trim(), city: s.city });
    for (const p of history) if (!names.has(p.property.trim().toLowerCase())) names.set(p.property.trim().toLowerCase(), { name: p.property.trim(), city: p.city });
    return [...names.values()]
      .sort((a, b) => byPortfolioOrder(a.name, b.name))
      .map(({ name }) => {
        const key = name.toLowerCase();
        const values = SITES.map((s): StarsValue | undefined => {
          // Stars as they were on the chosen day (daily history) …
          const point = asOfDay(history.filter(p => p.site === s.id && p.property.trim().toLowerCase() === key), stay.night);
          if (point?.rating != null) return { rating: point.rating, count: point.ratingsCount };
          // … or today's stars when the history has nothing yet.
          if (stay.night < stay.today) return undefined;
          const snap = snapshots.find(x => x.site === s.id && x.property.trim().toLowerCase() === key);
          if (!snap || snap.rating == null) return undefined;
          const rating = snap.scale && snap.scale !== 5 ? (snap.rating / snap.scale) * 5 : snap.rating;
          return { rating, count: snap.ratings_count };
        });
        return { name, city: names.get(key)?.city ?? '', values };
      });
  }, [snapshots, history, stay.night, stay.today]);

  // The date strip marks days that have saved stars.
  const dated = useMemo(() => history.map(p => ({ checkin: p.day })), [history]);
  const opened = rows.find(r => r.name === open);

  return (
    <div className="simple-page">
      <BetaNote />
      <StayDateBar records={dated} loading={loading} nightOnly kind="day" noun="star check" />
      <p className="simple-note">Stars from guests, out of 5. More stars = happier guests. Click a property to read what guests wrote.</p>
      {error && <div className="simple-alert" role="alert">Could not load reviews right now.</div>}
      <div className="simple-table-wrap">
        <table className="simple-table simple-table-clickable">
          <caption className="sr-only">Guest star ratings for each property</caption>
          <thead>
            <tr>
              <th scope="col">Property</th>
              {SITES.map(s => <th key={s.id} scope="col" className="num">{s.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.name}>
                <th scope="row">
                  <RowOpen label={`${row.name}: see reviews`} onOpen={() => setOpen(row.name)}>
                    <span className="simple-prop">
                      <PropertyPhoto name={row.name} variant="avatar" className="h-10 w-10 rounded-xl" />
                      <span>
                        <span className="simple-prop-name">{row.name}</span>
                        <span className="simple-prop-city">{row.city}</span>
                      </span>
                    </span>
                  </RowOpen>
                </th>
                {row.values.map((value, i) => (
                  <td key={SITES[i].id} className="num" data-label={SITES[i].label}><Stars value={value} /></td>
                ))}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={3} className="simple-empty">{error ? 'No reviews to show.' : 'Loading reviews…'}</td></tr>}
          </tbody>
        </table>
      </div>

      {opened && (
        <ReviewDetail
          name={opened.name}
          city={opened.city}
          history={history}
          log={log}
          property={properties.find(p => p.name.trim().toLowerCase() === opened.name.toLowerCase())}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
};
