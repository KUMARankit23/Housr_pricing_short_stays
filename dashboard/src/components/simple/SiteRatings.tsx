import { Star } from 'lucide-react';
import { RATING_SITES, type SiteRatings as Ratings } from '../../lib/ratings';

/** "MMT ★ 4.2 · Goibibo ★ 4.0 · Google ★ 4.1": the latest guest stars on each website, next to a property name. */
export const SiteRatings: React.FC<{ ratings?: Ratings; className?: string }> = ({ ratings, className }) => {
  const shown = RATING_SITES.filter(s => ratings?.[s.id] != null);
  if (!shown.length) return null;
  return (
    <span className={`site-ratings${className ? ` ${className}` : ''}`}>
      {shown.map(s => (
        <span key={s.id} className="site-rating" title={`${s.label}: ${ratings![s.id]!.toFixed(1)} out of 5 stars`}>
          <span className="site-rating-site" aria-hidden="true">{s.short}</span>
          <span className="sr-only">{s.label}</span>
          <Star aria-hidden="true" size={12} className="stars-icon" />
          {ratings![s.id]!.toFixed(1)}
          <span className="sr-only"> out of 5 stars</span>
        </span>
      ))}
    </span>
  );
};
