import { useEffect, useState } from 'react';
import { ArrowLeft, LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { authService } from '../../services/authService';
import type { BackTarget } from '../../hooks/useNavHistory';
import { PropertySearch } from './PropertySearch';
import '../../styles/tokens.css';

interface HeaderProps {
  title: string;
  /** Eyebrow above the title (the page's sidebar group) */
  eyebrow?: string;
  back?: BackTarget | null;
  /** Show the property search (header search = global property filter) */
  showSearch?: boolean;
  onRefresh?: () => void;
  userRole?: string;
  onSignOut?: () => void;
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

export const Header: React.FC<HeaderProps> = ({ title, eyebrow = 'Workspace', back, showSearch = false, onRefresh, userRole, onSignOut }) => {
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
          {showSearch && <PropertySearch />}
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
