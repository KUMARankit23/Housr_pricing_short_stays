import { useContext, useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Home, LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { authService } from '../../services/authService';
import type { BackTarget } from '../../hooks/useNavHistory';
import { PropertySearch } from './PropertySearch';
import { HousrLogo } from '../brand/HousrLogo';
import { BetaBadge } from '../ui/BetaBadge';
import { usePropertyFilter } from '../../hooks/propertyFilterContext';
import { StayDateContext } from '../../hooks/stayDateContext';
import '../../styles/tokens.css';

interface HeaderProps {
  title: string;
  /** The page is still being tested: "Beta" next to the title. */
  beta?: boolean;
  /** Shown in place of the live clock, e.g. <LastFetched /> (when the newest price was saved). */
  status?: ReactNode;
  back?: BackTarget | null;
  /** Show the property search (header search = global property filter) */
  showSearch?: boolean;
  onRefresh?: () => void;
  onSignOut?: () => void;
  /** Go to the home page (the Prices tab). Home also resets the city, property and night. */
  onHome?: () => void;
  /** Inside the sidebar shell: only Back, the title and the search. The sidebar holds the rest. */
  compact?: boolean;
}

function useClock(): string {
  const format = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  const [now, setNow] = useState(format);
  useEffect(() => {
    const id = window.setInterval(() => setNow(format()), 30000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export const Header: React.FC<HeaderProps> = ({ title, beta = false, status, back, showSearch = false, onRefresh, onSignOut, onHome, compact = false }) => {
  const { theme, toggleTheme } = useTheme();
  const clock = useClock();
  const filter = usePropertyFilter();
  // Optional: the header also works outside the date provider (sign-in, isolated tests).
  const stay = useContext(StayDateContext);

  /** Start over: Prices tab, all cities, all properties, tonight. */
  const goHome = () => {
    filter.clear();
    filter.setCity(null);
    stay?.goTonight();
    onHome?.();
  };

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
      {/* Logo, Back and the page title; the actions sit on the right. */}
      <div className="mx-auto flex min-h-16 w-full max-w-[var(--content-max)] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:flex-nowrap sm:px-6 lg:px-8">
          {compact ? null : onHome ? (
            <button type="button" onClick={goHome} className="logo-home order-1 flex shrink-0 items-center" aria-label="Housr home" title="Home">
              <HousrLogo height={26} />
            </button>
          ) : (
            <span className="order-1 flex shrink-0 items-center"><HousrLogo height={26} /></span>
          )}
          {onHome && (
            <button type="button" onClick={goHome} aria-label="Home: tonight's prices for all properties" title="Home: tonight's prices for all properties" className="back-btn home-btn order-1">
              <Home aria-hidden="true" size={16} />
              <span className="hidden sm:inline">Home</span>
            </button>
          )}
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
          <div className="order-3 flex min-w-0 basis-full items-center gap-2 sm:order-2 sm:flex-1 sm:basis-auto">
            <h1 className="truncate text-lg font-extrabold leading-7 tracking-tight text-ink-primary sm:text-xl">
              {title}
            </h1>
            {beta && <BetaBadge large />}
          </div>

        <div className="order-2 ml-auto flex shrink-0 items-center gap-2 sm:order-3">
          {showSearch && <PropertySearch />}
          {!compact && (<>
          {status ?? (
            <span className="header-pill hidden lg:inline-flex" title="New prices load by themselves every minute while this page is open.">
              <span aria-hidden="true" className="live-dot" />
              Live · {clock}
            </span>
          )}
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
            <button type="button" aria-label="Load the newest prices" title="Load the newest prices" onClick={onRefresh} className="header-icon-btn">
              <RefreshCw aria-hidden="true" size={16} />
            </button>
          )}
          <button type="button" onClick={handleSignOut} aria-label="Sign out" title="Sign out" className="header-icon-btn">
            <LogOut aria-hidden="true" size={16} />
          </button>
          </>)}
        </div>
      </div>
    </header>
  );
};
