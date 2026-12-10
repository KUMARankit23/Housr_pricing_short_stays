import { useEffect, useId, useState } from 'react';
import { ChevronDown, MapPin, Sparkles } from 'lucide-react';
import { bannerUrl, type PageMeta } from '../../lib/pageMeta';
import { propertyPhoto } from '../../lib/propertyPhotos';

/**
 * Top of every page: a collapsible "Key takeaways" bar (how to read the page) and a slim banner
 * with the page name and what it shows. Presentation only. Render with key={page.id} so the bar
 * starts collapsed on every page.
 */
export const PageIntro: React.FC<{ page: PageMeta }> = ({ page }) => {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const photo = propertyPhoto(page.bannerProperty);
  // Name the property only once its photo has actually loaded (otherwise a room photo shows).
  const [photoShown, setPhotoShown] = useState(false);
  useEffect(() => {
    if (!photo) return;
    const probe = new Image();
    probe.onload = () => setPhotoShown(true);
    probe.src = photo;
    return () => { probe.onload = null; };
  }, [photo]);
  const layers = [photo && `url(${photo})`, `url(${bannerUrl(page.banner)})`].filter(Boolean).join(', ');

  return (
    <div className="page-intro mx-auto w-full max-w-[1440px] space-y-4 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
      <section className="takeaways" aria-label="Key takeaways">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen(value => !value)}
          className="takeaways-toggle"
        >
          <Sparkles aria-hidden="true" size={16} className="shrink-0 text-[var(--brand-gold)]" />
          <span className="font-bold text-ink-primary">Key takeaways</span>
          <span className="truncate text-ink-secondary">— {page.label}</span>
          <span className="ml-1 hidden text-xs text-ink-muted sm:inline">{open ? 'Click to collapse' : 'Click to expand'}</span>
          <ChevronDown aria-hidden="true" size={16} className={`ml-auto shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <ul id={panelId} className="takeaways-list">
            {page.takeaways.map(tip => <li key={tip}>{tip}</li>)}
          </ul>
        )}
      </section>

      <div className="page-banner" style={{ backgroundImage: `var(--banner-shade), ${layers}` }}>
        {photoShown && (
          <span className="banner-chip"><MapPin aria-hidden="true" size={12} /> {page.bannerProperty}</span>
        )}
        <p className="page-banner-text">
          <strong>{page.label}</strong>
          <span> — {page.description}</span>
        </p>
      </div>
    </div>
  );
};
