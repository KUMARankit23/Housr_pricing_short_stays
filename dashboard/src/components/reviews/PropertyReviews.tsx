import { useState } from 'react';
import { ChevronDown, MessageSquareText, Star } from 'lucide-react';
import type { ReviewSnapshot } from '../../types/review';
import { formatTimestamp } from '../../lib/format';

const SITE_LABEL = { makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' } as const;
const SITE_DOT = { makemytrip: 'makemytrip', goibibo: 'goibibo' } as const;

function ratingTone(rating: number | null, scale: number) {
  if (rating == null) return { bg: 'var(--neutral-bg)', fg: 'var(--neutral-fg)' };
  const pct = rating / (scale || 5);
  if (pct >= 0.8) return { bg: 'var(--brand-mint)', fg: 'var(--brand-teal)' };
  if (pct >= 0.65) return { bg: 'var(--warning-bg)', fg: 'var(--warning-fg)' };
  return { bg: 'var(--brand-blush)', fg: 'var(--brand-coral)' };
}

function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} aria-hidden="true" size={12} className={i < full ? 'fill-current' : ''} style={{ color: i < full ? 'var(--brand-gold)' : 'var(--border-strong)' }} />
      ))}
    </span>
  );
}

/** Compact MakeMyTrip / Goibibo rating chips plus an expandable list of the latest guest reviews. */
export function PropertyReviews({ snapshots }: { snapshots: ReviewSnapshot[] }) {
  const [open, setOpen] = useState(false);
  const sorted = [...snapshots].sort((a, b) => a.site.localeCompare(b.site));
  const total = sorted.reduce((n, s) => n + s.reviews.length, 0);

  if (!sorted.length) {
    return <p className="mt-3 text-xs text-ink-muted">Guest ratings appear after the next collection run.</p>;
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        {sorted.map(s => {
          const tone = ratingTone(s.rating, s.scale);
          return (
            <span key={s.site} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
              style={{ background: tone.bg, color: tone.fg }}
              title={`${SITE_LABEL[s.site]} · updated ${formatTimestamp(s.updated_at)}`}>
              <span className="ota-dot" data-ota={SITE_DOT[s.site]} />
              {SITE_LABEL[s.site]}
              <Star aria-hidden="true" size={12} className="fill-current" />
              {s.rating != null ? `${s.rating}/${s.scale}` : '—'}
              {s.label && <span className="font-medium opacity-80">· {s.label}</span>}
              {s.ratings_count != null && <span className="font-medium opacity-80">· {s.ratings_count.toLocaleString('en-IN')} ratings</span>}
            </span>
          );
        })}
        {total > 0 && (
          <button type="button" className="chip h-7" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            <MessageSquareText aria-hidden="true" size={13} /> {open ? 'Hide' : 'Latest'} reviews ({total})
            <ChevronDown aria-hidden="true" size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {open && (
        <div className="rise mt-3 space-y-3">
          {sorted.map(s => s.reviews.length > 0 && (
            <section key={s.site} aria-label={`${SITE_LABEL[s.site]} reviews`}>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <span className="ota-dot" data-ota={SITE_DOT[s.site]} /> {SITE_LABEL[s.site]}
                <span className="font-medium normal-case tracking-normal">· updated {formatTimestamp(s.updated_at)}</span>
              </p>
              <ul className="space-y-2">
                {s.reviews.map((r, i) => (
                  <li key={i} className="rounded-xl bg-[var(--bg-hover)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <Stars value={r.rating} />
                        {r.title && <span className="text-xs font-bold text-ink-primary">{r.title}</span>}
                      </span>
                      <span className="text-[11px] text-ink-muted">{[r.author, r.traveller, r.when].filter(Boolean).join(' · ')}</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-ink-secondary">{r.text || <em className="text-ink-muted">Rating only, no comment.</em>}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
