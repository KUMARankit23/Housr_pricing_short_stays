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
