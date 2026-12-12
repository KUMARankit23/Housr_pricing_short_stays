import type { PriceCell } from '../../lib/simpleView';
import { fmtTime, formatINR } from '../../lib/format';

/** One price box: "₹1,785", "Sold out" or "—", green with "Cheapest" when it is the lowest. */
export const PriceTag: React.FC<{ text: string; cheapest?: boolean; muted?: boolean }> = ({ text, cheapest = false, muted = false }) => (
  <span className="price-tag" data-cheapest={cheapest || undefined} data-muted={muted || undefined}>
    <span className="price-tag-amount">{text}</span>
    {cheapest && <span className="price-tag-flag">Cheapest</span>}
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
 * The line under a box, so the backend team can check it:
 * sold out → where and when it was seen, linked to that page for the night;
 * a range → "est. from MakeMyTrip ₹…" (Goibibo was not read for this night).
 */
export const CellNote: React.FC<{ cell: PriceCell; link?: string | null }> = ({ cell, link }) => {
  if (cell.kind === 'range') {
    const how = cell.basis === 'hotel' ? "this hotel's usual Goibibo gap" : cell.basis === 'all' ? 'the usual Goibibo gap across hotels' : 'the usual Goibibo gap (3–12 Dec)';
    return (
      <span className="price-from" title={`Goibibo was not read for this night. Estimated from MakeMyTrip ${formatINR(cell.from)} and ${how}.`}>
        est. from MMT {formatINR(cell.from)}
      </span>
    );
  }
  if (cell.kind !== 'sold_out' || (!cell.site && !cell.at)) return null;
  const where = cell.estimated ? `per ${SITE_NAME[cell.site ?? ''] ?? cell.site}` : `seen${cell.site ? ` on ${SITE_NAME[cell.site] ?? cell.site}` : ''}`;
  const text = `${where}${cell.at ? ` · ${fmtTime(cell.at)}` : ''}`;
  return link ? (
    <a className="price-from cell-link" href={link} target="_blank" rel="noopener noreferrer" title="Open that page for this night to check">
      {text} ↗
    </a>
  ) : <span className="price-from">{text}</span>;
};
