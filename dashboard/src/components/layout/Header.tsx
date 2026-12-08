import { RefreshCw, Moon, Sun, Clock3, LogOut } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';
import { authService } from '../../services/authService';
import '../../styles/tokens.css';

interface HeaderProps {
  title: string;
  onRefresh?: () => void;
  userRole?: string;
  onSignOut?: () => void;
}

const descriptions: Record<string, string> = {
  'Dashboard Overview': 'A concise view of captured pricing and market availability.',
  'Property Pricing': 'Compare captured prices and availability across channels.',
  'Property Management': 'Review the configured property portfolio and OTA links.',
  'Historical Analytics': 'Explore recorded pricing observations by property.',
  'Pricing Intelligence': 'Review observed price gaps and data quality signals.',
  'Collection Logs': 'Inspect captured records and their validation warnings.',
  'Ratings & Reviews': 'Guest ratings and reviews from MakeMyTrip and Goibibo, by property, city and period.',
  'Settings & Configuration': 'Review application configuration and integration status.'
};

const sections: Record<string, string> = {
  'Dashboard Overview': 'Revenue intelligence',
  'Property Pricing': 'Pricing workspace',
  'Property Management': 'Property portfolio',
  'Historical Analytics': 'Market analytics',
  'Pricing Intelligence': 'Decision support',
  'Collection Logs': 'Data collection',
  'Ratings & Reviews': 'Guest experience',
  'Settings & Configuration': 'Workspace settings'
};

export const Header: React.FC<HeaderProps> = ({ title, onRefresh, userRole, onSignOut }) => {
  const { theme, toggleTheme } = useTheme();
  const description = descriptions[title] || 'Housr pricing intelligence workspace.';
  const section = sections[title] || 'Workspace';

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
    <header className="sticky top-0 z-30 border-b border-line bg-[color-mix(in_srgb,var(--bg-surface-1)_85%,transparent)] backdrop-blur-md">
      <div className="flex min-h-16 items-center justify-between gap-4 px-4 pl-16 pr-4 sm:px-6 sm:pl-16 lg:px-8 lg:pl-8">
        <div className="min-w-0 flex-1">
          <nav aria-label="Breadcrumb" className="mb-1 min-w-0">
            <ol className="flex min-w-0 items-center gap-2 text-xs text-ink-muted">
              <li className="truncate font-semibold brand-gradient-text">Housr</li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" className="min-w-0 truncate text-ink-secondary">{section}</li>
            </ol>
          </nav>
          <h1 className="truncate text-lg font-extrabold leading-7 tracking-tight text-ink-primary sm:text-xl">
            {title}
          </h1>
          <p className="mt-1 hidden max-w-3xl truncate text-sm text-ink-secondary sm:block">
            {description}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {userRole && (
            <span
              className="hidden items-center gap-1.5 text-xs text-ink-muted px-2 py-1 rounded-md bg-surface-hover lg:inline-flex"
              title={`Logged in as ${userRole}`}
            >
              <span className="hidden xl:inline">Role: {userRole}</span>
            </span>
          )}
          <span
            className="hidden items-center gap-1.5 text-xs text-ink-muted lg:inline-flex"
            title="Data refreshes every minute while this page is visible."
          >
            <Clock3 aria-hidden="true" size={14} />
            <span className="hidden xl:inline">Live · refreshes every minute</span>
          </span>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface-1 text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
          >
            {theme === 'dark'
              ? <Sun aria-hidden="true" size={17} />
              : <Moon aria-hidden="true" size={17} />}
          </button>
          {onRefresh && (
            <button
              type="button"
              aria-label="Refresh dashboard"
              onClick={onRefresh}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-surface-1 px-3 text-sm font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
            >
              <RefreshCw aria-hidden="true" size={16} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-line bg-surface-1 px-3 text-sm font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink-primary"
          >
            <LogOut aria-hidden="true" size={16} />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
};
