import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, IndianRupee, MoreHorizontal, Star, Swords } from 'lucide-react';
import { MAIN_TABS, MORE_GROUPS, MORE_PAGES, PAGES, type PageId } from '../../lib/pageMeta';
import { BetaBadge } from '../ui/BetaBadge';

const TAB_ICONS: Partial<Record<PageId, typeof Star>> = { prices: IndianRupee, comps: Swords, reviews: Star };

interface TabBarProps {
  currentPage: PageId;
  onPageChange: (page: PageId) => void;
}

/**
 * The main navigation: three big tabs (Prices, Competitors, Reviews) and a "More" menu with the
 * charts, analysis and setup pages. Replaces the sidebar (11 Dec 2026) so the everyday pages are one click away and
 * nothing else competes for attention.
 */
export const TabBar: React.FC<TabBarProps> = ({ currentPage, onPageChange }) => {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const moreActive = MORE_PAGES.includes(currentPage);

  // Close the menu on Escape (focus back on "More") or a click outside it.
  useEffect(() => {
    if (!open) return;
    wrapRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = Array.from(wrapRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      if (!items.length) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next].focus();
    };
    const onClick = (event: MouseEvent) => { if (!wrapRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  const go = (page: PageId) => { setOpen(false); onPageChange(page); };

  return (
    <nav aria-label="Main" className="main-tabs">
      <div className="main-tabs-inner">
        {MAIN_TABS.map(id => {
          const Icon = TAB_ICONS[id] ?? Star;
          const active = currentPage === id;
          return (
            <button key={id} type="button" className="main-tab" aria-current={active ? 'page' : undefined} onClick={() => go(id)}>
              <Icon aria-hidden="true" size={20} className="main-tab-icon" />
              <span className="main-tab-text">
                <span className="main-tab-label">{PAGES[id].label}{PAGES[id].beta && <BetaBadge />}</span>
                <span className="main-tab-hint">{PAGES[id].hint}</span>
              </span>
            </button>
          );
        })}
        <div ref={wrapRef} className="main-tabs-more">
          <button
            ref={buttonRef}
            type="button"
            className="main-tab main-tab-small"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={open ? menuId : undefined}
            aria-current={moreActive ? 'page' : undefined}
            onClick={() => setOpen(value => !value)}
          >
            <MoreHorizontal aria-hidden="true" size={20} className="main-tab-icon" />
            <span className="main-tab-label">{moreActive ? PAGES[currentPage].label : 'More'}</span>
            <ChevronDown aria-hidden="true" size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <div id={menuId} role="menu" aria-label="More pages" className="main-tabs-menu">
              {MORE_GROUPS.map(group => (
                <div key={group.title} role="group" aria-label={group.title}>
                  <p className="main-tabs-menu-group">{group.title}</p>
                  {group.pages.map(id => (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      className="main-tabs-menu-item"
                      aria-current={currentPage === id ? 'page' : undefined}
                      onClick={() => go(id)}
                    >
                      <span className="font-semibold text-ink-primary">{PAGES[id].label}{PAGES[id].beta && <BetaBadge />}</span>
                      <span className="text-xs text-ink-muted">{PAGES[id].hint}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};
