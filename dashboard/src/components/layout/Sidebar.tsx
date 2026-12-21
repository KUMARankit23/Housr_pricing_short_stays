import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Home, TrendingUp, LayoutGrid, LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import { HousrLogo } from '../brand/HousrLogo';
import { BetaBadge } from '../ui/BetaBadge';
import { useTheme } from '../../hooks/useTheme';
import { usePropertyFilter } from '../../hooks/propertyFilterContext';
import { useStayDate } from '../../hooks/stayDateContext';
import { usePricingRecords } from '../../hooks/usePricingRecords';
import { useCompSets } from '../../hooks/useCompSets';
import { authService } from '../../services/authService';
import { newestCapture } from './LastFetched';
import { CITIES, TRACKED_PROPERTIES, cityOfProperty } from '../../lib/portfolio';
import { FORECAST_PAGE, HOME_PAGE, MAIN_TABS, MORE_GROUPS, PAGES, type PageId } from '../../lib/pageMeta';
import { formatDay, relativeDayLabel } from '../../lib/stayDate';
import { usePhone } from '../../hooks/usePhone';

/** How many of our properties are in each city. */
const COUNT = new Map(CITIES.map(city => [city, TRACKED_PROPERTIES.filter(name => cityOfProperty(name) === city).length]));
const STALE_MS = 3 * 3600_000;
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
const dayMonth = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const ymd = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Kolkata' });

/** The other pages, in the "More" list: the three simple tables first, then charts and setup. */
const MORE_LIST: { title: string; pages: PageId[] }[] = [{ title: 'Tables', pages: MAIN_TABS }, ...MORE_GROUPS];

/** The night: previous / the date (opens the calendar) / next. Shared by the top bar and the phone bar. */
export const NightStepper: React.FC = () => {
  const stay = useStayDate();
  const dateRef = useRef<HTMLInputElement>(null);
  const tag = relativeDayLabel(stay.night, stay.today);

  const openCalendar = () => {
    const input = dateRef.current;
    if (!input) return;
    try { input.showPicker(); } catch { input.focus(); }
  };

  return (
    <div className="hb-night">
      <div className="hb-stepper" role="group" aria-label="Choose a night">
        <button type="button" onClick={() => stay.shiftNight(-1)} aria-label="Previous night"><ChevronLeft aria-hidden="true" size={16} /></button>
        <button type="button" className="hb-datebtn" onClick={openCalendar} aria-label={`Night of ${formatDay(stay.night)}. Open the calendar`}>
          <CalendarDays aria-hidden="true" size={15} />
          <span>{formatDay(stay.night)}</span>
          {tag && <span className="hb-pill hb-pill-bad hb-phone-only">{tag}</span>}
        </button>
        <button type="button" onClick={() => stay.shiftNight(1)} aria-label="Next night"><ChevronRight aria-hidden="true" size={16} /></button>
      </div>
      <input
        ref={dateRef}
        type="date"
        className="hb-date-input"
        aria-label="Night"
        tabIndex={-1}
        value={stay.night}
        onChange={event => stay.setNight(event.target.value)}
      />
    </div>
  );
};

/** "Checked 9:33 am · Today, 13 Dec": when the newest price was saved (amber once it is 3 hours old). */
export const CheckedStatus: React.FC = () => {
  const stay = useStayDate();
  const { data: records, loading } = usePricingRecords();
  const { prices } = useCompSets();
  // The clock, re-read every minute, so "checked" turns amber when prices get old.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const last = useMemo(
    () => newestCapture([...records.map(r => r.capturedAt), ...prices.map(p => p.capturedAt)]),
    [records, prices]
  );
  const lastDate = last == null ? null : new Date(last);
  const checkedToday = lastDate != null && ymd.format(lastDate) === stay.today;
  const stale = last != null && now - last > STALE_MS;

  return (
    <div className="hb-status" role="status" title="The newest price saved. New prices load by themselves every minute.">
      <i aria-hidden="true" data-stale={stale || last == null || undefined} />
      <span>
        <b>{lastDate ? <><span className="hb-status-word">Checked </span>{clock.format(lastDate)}</> : loading ? 'Loading…' : 'Not checked yet'}</b>
        {lastDate && <small>{checkedToday ? 'Today, ' : ''}{dayMonth.format(lastDate)}</small>}
      </span>
    </div>
  );
};

/** All cities, then each city with how many properties it has. Shared by the top bar and the phone bar. */
export const CityList: React.FC = () => {
  const filter = usePropertyFilter();
  return (
    <div className="hb-citylist" role="group" aria-label="Choose a city">
      <button type="button" aria-pressed={!filter.city} onClick={() => filter.setCity(null)}>
        <i aria-hidden="true" />All cities<small>{TRACKED_PROPERTIES.length}</small>
      </button>
      {CITIES.map(name => (
        <button key={name} type="button" aria-pressed={filter.city === name} onClick={() => filter.setCity(filter.city === name ? null : name)}>
          <i aria-hidden="true" />{name}<small>{COUNT.get(name)}</small>
        </button>
      ))}
    </div>
  );
};

interface SidebarProps {
  currentPage: PageId;
  onPageChange: (page: PageId) => void;
  onRefresh: () => void;
  onSignOut: () => void;
}

/**
 * The left sidebar, on every page: logo (home), Home, the other pages under "More", Refresh, theme
 * and sign out. The night, the city filter and the last check are in the bar above the page
 * (TopBar). On phones this turns into the bar on top and carries those three itself.
 */
export const Sidebar: React.FC<SidebarProps> = ({ currentPage, onPageChange, onRefresh, onSignOut }) => {
  const stay = useStayDate();
  const filter = usePropertyFilter();
  const { theme, toggleTheme } = useTheme();
  const phone = usePhone();
  const onMorePage = currentPage !== HOME_PAGE && currentPage !== FORECAST_PAGE;
  const [moreOpen, setMoreOpen] = useState(onMorePage);
  /** Start over: Home, all cities, all properties, tonight. */
  const goHome = () => {
    filter.clear();
    filter.setCity(null);
    stay.goTonight();
    onPageChange(HOME_PAGE);
  };

  const signOut = async () => {
    try { await authService.logout(); } catch (err) { console.error('Sign out error:', err); }
    onSignOut();
  };

  return (
    <aside className="hb-side" aria-label={phone ? 'Navigation and filters' : 'Navigation'}>
      <button type="button" className="hb-brand" onClick={goHome} aria-label="Housr home" title="Home: tonight, all cities">
        <HousrLogo height={24} />
        <span>Short stays</span>
      </button>

      {/* Always in view, on every page: back to Home (tonight, all cities, all properties). */}
      <button
        type="button"
        className="hb-home"
        onClick={goHome}
        aria-current={currentPage === HOME_PAGE ? 'page' : undefined}
        title="Home: tonight, all cities"
      >
        <Home aria-hidden="true" size={16} />
        <span>Home</span>
      </button>
      {/* No room on the phone bar: there it is the first line under "More". */}
      {!phone && (
        <button
          type="button"
          className="hb-home"
          onClick={() => onPageChange(FORECAST_PAGE)}
          aria-current={currentPage === FORECAST_PAGE ? 'page' : undefined}
          title="Our prices for the next 10 nights"
        >
          <TrendingUp aria-hidden="true" size={16} />
          <span>Forecast</span>
        </button>
      )}

      {phone && currentPage !== FORECAST_PAGE && <NightStepper />}
      {phone && <CityList />}

      <nav className="hb-more" aria-label="More pages">
        <button type="button" className="hb-morebtn" aria-expanded={moreOpen} onClick={() => setMoreOpen(open => !open)}>
          <LayoutGrid aria-hidden="true" size={16} />
          <span>{onMorePage ? PAGES[currentPage].label : 'More'}</span>
          <ChevronDown aria-hidden="true" size={14} className={moreOpen ? 'rotate-180' : ''} />
        </button>
        {moreOpen && (
          <div className="hb-morelist">
            {phone && (
              <button type="button" className="hb-morelink" aria-current={currentPage === FORECAST_PAGE ? 'page' : undefined} onClick={() => onPageChange(FORECAST_PAGE)}>
                {PAGES[FORECAST_PAGE].label}
              </button>
            )}
            {MORE_LIST.map(group => (
              <div key={group.title} role="group" aria-label={group.title}>
                <p className="hb-moregroup">{group.title}</p>
                {group.pages.map(id => (
                  <button
                    key={id}
                    type="button"
                    className="hb-morelink"
                    aria-current={currentPage === id ? 'page' : undefined}
                    onClick={() => onPageChange(id)}
                  >
                    {PAGES[id].label}{PAGES[id].beta && <BetaBadge />}
                  </button>
                ))}
              </div>
            ))}
            {/* On phones the foot buttons are hidden, so theme and sign out live here. */}
            <div className="hb-more-extra">
              <button type="button" className="hb-morelink" onClick={toggleTheme}>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
              <button type="button" className="hb-morelink" onClick={signOut}>Sign out</button>
            </div>
          </div>
        )}
      </nav>

      <div className="hb-side-foot">
        {phone && <CheckedStatus />}
        <div className="hb-foot-row">
          <button type="button" className="hb-btn hb-refresh" onClick={onRefresh} aria-label="Load the newest prices" title="Load the newest prices">
            <RefreshCw aria-hidden="true" size={15} /><span>Refresh</span>
          </button>
          <button type="button" className="hb-btn hb-icon" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
            {theme === 'dark' ? <Sun aria-hidden="true" size={15} /> : <Moon aria-hidden="true" size={15} />}
          </button>
          <button type="button" className="hb-btn hb-icon" onClick={signOut} aria-label="Sign out" title="Sign out">
            <LogOut aria-hidden="true" size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
};
