import type { PriceCell } from '../../lib/simpleView';
import { fmtTime, formatINR } from '../../lib/format';

/** One price box: "₹1,785", "Sold out" or "—", green with "Cheapest" (or `flag`) when it is the lowest. */
export const PriceTag: React.FC<{ text: string; cheapest?: boolean; muted?: boolean; flag?: string }> = ({ text, cheapest = false, muted = false, flag = 'Cheapest' }) => (
  <span className="price-tag" data-cheapest={cheapest || undefined} data-muted={muted || undefined}>
    <span className="price-tag-amount">{text}</span>
    {cheapest && <span className="price-tag-flag">{flag}</span>}
  </span>
);

/** The clickable name in a row; its click area covers the whole row (see .row-open in CSS). */
export const RowOpen: React.FC<{ label: string; onOpen: () => void; children: React.ReactNode }> = ({ label, onOpen, children }) => (
  <button type="button" className="row-open" onClick={onOpen} aria-label={label}>
    {children}
  </button>
);

const SITE_NAME: Record<string, string> = { makemytrip: 'MakeMyTrip', goibibo: 'Goibibo', housr: 'our site' };

/**
 * The line under a box, so the backend team can check it: sold out → where and when it was
 * seen, linked to that page for the night. A range shows no line (screen readers hear that it
 * is estimated from MakeMyTrip).
 */
export const CellNote: React.FC<{ cell: PriceCell; link?: string | null }> = ({ cell, link }) => {
  if (cell.kind === 'range') return <span className="sr-only"> (estimated from MakeMyTrip {formatINR(cell.from)})</span>;
  if (cell.kind !== 'sold_out' || (!cell.site && !cell.at)) return null;
  const where = cell.estimated ? `per ${SITE_NAME[cell.site ?? ''] ?? cell.site}` : `seen${cell.site ? ` on ${SITE_NAME[cell.site] ?? cell.site}` : ''}`;
  const text = `${where}${cell.at ? ` · ${fmtTime(cell.at)}` : ''}`;
  return link ? (
    <a className="price-from cell-link" href={link} target="_blank" rel="noopener noreferrer" title="Open that page for this night to check">
      {text} ↗
    </a>
  ) : <span className="price-from">{text}</span>;
};
