import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeft, LogOut, Moon, RefreshCw, Search, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { authService } from '../../services/authService';
import type { BackTarget } from '../../hooks/useNavHistory';
import { PAGE_IDS, PAGES, type PageId } from '../../lib/pageMeta';
import '../../styles/tokens.css';

interface HeaderProps {
  title: string;
  /** Eyebrow above the title (the page's sidebar group) */
  eyebrow?: string;
  back?: BackTarget | null;
  onJump?: (page: PageId) => void;
  onRefresh?: () => void;
  userRole?: string;
  onSignOut?: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

function useClock(): string {
  const format = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  const [now, setNow] = useState(format);
  useEffect(() => {
    const id = window.setInterval(() => setNow(format()), 30000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/** "Search or jump to…": filters the page list; Enter or click opens the page. Ctrl/⌘+K opens it. */
const JumpTo: React.FC<{ onJump: (page: PageId) => void }> = ({ onJump }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PAGE_IDS.filter(id => {
      const p = PAGES[id];
      return !q || `${p.label} ${p.title} ${p.group} ${p.description}`.toLowerCase().includes(q);
    });
  }, [query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuery('');
        setActive(0);
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const openJump = () => { setQuery(''); setActive(0); setOpen(true); };

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };
  const choose = (id: PageId) => { close(false); onJump(id); };

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={openJump}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Search or jump to a page"
        className="header-search"
      >
        <Search aria-hidden="true" size={15} />
        <span className="hidden md:inline">Search or jump to…</span>
        <kbd className="hidden md:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close search" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => close()} />
          <div role="dialog" aria-label="Jump to a page" className="popover absolute right-0 top-11 z-50 w-[min(92vw,360px)] p-2">
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={matches[active] ? `${listId}-${matches[active]}` : undefined}
              aria-label="Jump to page"
              placeholder="Type a page name…"
              className="input"
              value={query}
              onChange={event => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={event => {
                if (event.key === 'Escape') { event.preventDefault(); close(); }
                else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min(i + 1, matches.length - 1)); }
                else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
                else if (event.key === 'Enter' && matches[active]) { event.preventDefault(); choose(matches[active]); }
              }}
            />
            <ul id={listId} role="listbox" aria-label="Pages" className="mt-2 max-h-80 overflow-y-auto">
              {matches.map((id, index) => (
                <li
                  key={id}
                  id={`${listId}-${id}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(id)}
                  className={`cursor-pointer rounded-md px-3 py-2 ${index === active ? 'bg-surface-hover' : ''}`}
                >
                  <span className="block text-sm font-semibold text-ink-primary">{PAGES[id].label}</span>
                  <span className="block text-xs text-ink-muted">{PAGES[id].group}</span>
                </li>
              ))}
              {matches.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">No page matches “{query}”.</li>}
            </ul>
          </div>
        </>
      )}
    </div>
  );
};

export const Header: React.FC<HeaderProps> = ({ title, eyebrow = 'Workspace', back, onJump, onRefresh, userRole, onSignOut }) => {
  const { theme, toggleTheme } = useTheme();
  const clock = useClock();

  const handleSignOut = async () => {
    try {
      await authService.logout();
      onSignOut?.();
    } catch (err) {
      console.error('Sign out error:', err);
      onSignOut?.();
    }
  };

  return (
    <header className="app-topbar sticky top-0 z-30">
      {/* Phones: Back and the actions share the first row, the title gets a full row below. */}
      <div className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-16 pr-4 sm:flex-nowrap sm:px-6 sm:pl-16 lg:px-8 lg:pl-8">
          {back && (
            <button
              type="button"
              onClick={back.go}
              aria-label={`Back to ${back.label}`}
              title={`Back to ${back.label}`}
              className="back-btn order-1"
            >
              <ArrowLeft aria-hidden="true" size={16} />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <div className="order-3 min-w-0 basis-full sm:order-2 sm:flex-1 sm:basis-auto">
            <p className="eyebrow truncate"><span aria-hidden="true" className="eyebrow-dot" />{eyebrow}</p>
            <h1 className="truncate text-lg font-extrabold leading-7 tracking-tight text-ink-primary sm:text-xl">
              {title}
            </h1>
          </div>

        <div className="order-2 ml-auto flex shrink-0 items-center gap-2 sm:order-3">
          {onJump && <JumpTo onJump={onJump} />}
          {userRole && (
            <span className="header-pill hidden xl:inline-flex" title={`Logged in as ${userRole}`}>
              Role: {userRole}
            </span>
          )}
          <span className="header-pill hidden lg:inline-flex" title="Data refreshes every minute while this page is visible.">
            <span aria-hidden="true" className="live-dot" />
            LIVE · {clock}
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="header-icon-btn"
          >
            {theme === 'dark' ? <Sun aria-hidden="true" size={17} /> : <Moon aria-hidden="true" size={17} />}
          </button>
          {onRefresh && (
            <button type="button" aria-label="Refresh dashboard" title="Refresh" onClick={onRefresh} className="header-icon-btn">
              <RefreshCw aria-hidden="true" size={16} />
            </button>
          )}
          <button type="button" onClick={handleSignOut} aria-label="Sign out" title="Sign out" className="header-icon-btn">
            <LogOut aria-hidden="true" size={16} />
          </button>
        </div>
      </div>
    </header>
  );
};
