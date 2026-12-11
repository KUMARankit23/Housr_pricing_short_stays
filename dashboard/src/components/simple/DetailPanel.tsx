import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { PropertyPhoto } from '../brand/PropertyPhoto';

interface DetailPanelProps {
  title: string;
  subtitle?: string;
  /** Shown under the subtitle (the latest stars). */
  extra?: ReactNode;
  /** Show this property's photo at the top. */
  photoOf?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A panel that slides in from the right with more about one property or hotel.
 * Esc or the ✕ closes it; focus stays inside while it is open and goes back to the clicked row after.
 */
export const DetailPanel: React.FC<DetailPanelProps> = ({ title, subtitle, extra, photoOf, onClose, children }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="detail-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={panelRef} className="detail-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="detail-head">
          {photoOf && <PropertyPhoto name={photoOf} variant="avatar" className="h-12 w-12 rounded-xl" />}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="detail-title">{title}</h2>
            {subtitle && <p className="detail-subtitle">{subtitle}</p>}
            {extra}
          </div>
          <button ref={closeRef} type="button" className="night-picker-btn" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        <div className="detail-body">{children}</div>
      </div>
    </div>
  );
};

/** A titled block inside the panel. */
export const DetailSection: React.FC<{ title: string; note?: string; children: ReactNode }> = ({ title, note, children }) => (
  <section className="detail-section">
    <h3 className="detail-section-title">{title}</h3>
    {note && <p className="detail-note">{note}</p>}
    {children}
  </section>
);

/** Only real https links to the booking sites (or our own site) are shown. */
export function safeLink(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** "Open on MakeMyTrip ↗" buttons; hidden when there is no link. */
export const OpenLinks: React.FC<{ links: { label: string; url?: string | null }[] }> = ({ links }) => {
  const ok = links.flatMap(l => {
    const href = safeLink(l.url);
    return href ? [{ label: l.label, href }] : [];
  });
  if (!ok.length) return <p className="detail-note">No website links saved yet.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {ok.map(l => (
        <a key={l.label} className="btn btn-secondary" href={l.href} target="_blank" rel="noopener noreferrer">
          Open on {l.label} <ExternalLink aria-hidden="true" size={14} />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ))}
    </div>
  );
};
