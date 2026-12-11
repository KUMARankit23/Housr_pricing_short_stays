import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TabBar } from '../layout/TabBar';
import { CityFilter } from '../layout/CityFilter';
import { Header } from '../layout/Header';
import { PageIntro } from '../layout/PageIntro';
import { MORE_PAGES, PAGES } from '../../lib/pageMeta';
import { StayDateProvider } from '../../hooks/useStayDate';
import { useStayDate } from '../../hooks/stayDateContext';
import { freezeDate } from '../../test/fixtures';
import { Loader } from '../auth/Loader';
import { KPICard } from '../cards/KPICard';
import { DownloadButton, DownloadMenu } from '../ui/DownloadButton';
import { Building2 } from 'lucide-react';
import { mockApi } from '../../test/api';
import { propertyRows } from '../../test/fixtures';
import { PropertyFilterProvider } from '../../hooks/usePropertyFilter';
import { usePropertyFilter } from '../../hooks/propertyFilterContext';
import { PropertyFilterBar } from '../layout/PropertyFilterBar';

/** Shows the current global property filter so tests can read it. */
const optionTexts = () => screen.getAllByRole('option').map(o => (o.querySelector('.option-text') ?? o).textContent);

function FilterProbe() {
  const { selected } = usePropertyFilter();
  return <output data-testid="probe">{selected ? `${selected.name}|${selected.city}` : 'none'}</output>;
}

/** City, property and night, for the city filter and Home tests. */
function StateProbe() {
  const { selected, city, matches } = usePropertyFilter();
  const stay = useStayDate();
  return (
    <output data-testid="state">
      {`${city ?? 'all'}|${selected?.name ?? 'none'}|${stay.night}|${matches('Housr Wakad', 'Pune') ? 'wakad' : '-'}|${matches('Housr Sector 42', 'Gurgaon') ? 'sector42' : '-'}`}
    </output>
  );
}

describe('TabBar', () => {
  it('shows three big tabs and marks the open one', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<TabBar currentPage="prices" onPageChange={onPageChange} />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const tabs = within(nav).getAllByRole('button').filter(b => b.classList.contains('main-tab') && !b.hasAttribute('aria-haspopup'));
    expect(tabs.map(t => t.textContent)).toEqual([
      expect.stringContaining('Prices'), expect.stringContaining('Competitors'), expect.stringContaining('Reviews')
    ]);
    expect(tabs[0]).toHaveAttribute('aria-current', 'page');
    expect(tabs[1]).not.toHaveAttribute('aria-current');
    await user.click(tabs[2]);
    expect(onPageChange).toHaveBeenCalledWith('reviews');
  });

  it('"More" opens a grouped menu: keyboard, choose a page, Escape and outside click close it', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<div><TabBar currentPage="prices" onPageChange={onPageChange} /><p>outside</p></div>);
    const more = screen.getByRole('button', { name: /More/ });
    expect(more).toHaveAttribute('aria-haspopup', 'menu');
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'More pages' });
    expect(within(menu).getByRole('group', { name: 'Charts & analysis' })).toBeInTheDocument();
    expect(within(menu).getByRole('group', { name: 'Data & setup' })).toBeInTheDocument();
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map(i => i.querySelector('.font-semibold')?.textContent)).toEqual(MORE_PAGES.map(id => `${PAGES[id].label}${PAGES[id].beta ? 'Beta' : ''}`));

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(more).toHaveFocus();

    await user.click(more);
    await user.click(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await user.click(more);
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Price charts/ }));
    expect(onPageChange).toHaveBeenCalledWith('overview');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('the More button names the open page when it is one of the More pages', () => {
    render(<TabBar currentPage="logs" onPageChange={() => undefined} />);
    expect(screen.getByRole('button', { name: /Data log/ })).toHaveAttribute('aria-haspopup', 'menu');
    const tabs = screen.getAllByRole('button').filter(b => b.classList.contains('main-tab') && !b.hasAttribute('aria-haspopup'));
    expect(tabs.every(t => !t.hasAttribute('aria-current'))).toBe(true);
  });
});

describe('Header', () => {
  it('shows one h1 and toggles the theme', async () => {
    const user = userEvent.setup();
    render(<Header title="Reviews" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reviews');
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Home/ })).not.toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('light');
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('housr-theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }));
    expect(window.localStorage.getItem('housr-theme')).toBe('light');
  });

  it('signs out even when the request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockApi({ 'POST /api/auth/logout': () => Promise.reject(new TypeError('Failed to fetch')) });
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    render(<Header title="Unknown" onSignOut={onSignOut} />);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});

describe('Header back and property search', () => {
  it('Back names the previous page and calls it', async () => {
    const user = userEvent.setup();
    const go = vi.fn();
    render(<Header title="Comp Sets" back={{ label: 'Overview', go }} />);
    await user.click(screen.getByRole('button', { name: 'Back to Overview' }));
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('searches properties (not pages) and sets the global property filter', async () => {
    window.sessionStorage.clear();
    mockApi({ 'GET /api/properties': propertyRows() });
    const user = userEvent.setup();
    render(<PropertyFilterProvider><Header title="Dashboard Overview" showSearch /><FilterProbe /></PropertyFilterProvider>);
    const trigger = screen.getByRole('button', { name: 'Search properties' });
    await user.click(trigger);
    const box = screen.getByRole('combobox', { name: 'Search properties' });
    expect(box).toHaveFocus();
    // Active properties first (alphabetical), the inactive one last and marked
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(5));
    expect(optionTexts()).toEqual([
      'Housr BanjaraHyderabad', 'Housr KoramangalaBengaluru', 'Housr VizagVizag', 'Housr WakadPune', 'Housr GachibowliHyderabad · inactive'
    ]);
    expect(screen.queryByText(/Ratings & Reviews/)).not.toBeInTheDocument(); // no pages in the list

    // Search by city, several words, any order
    await user.type(box, 'hyderabad');
    expect(optionTexts()).toEqual(['Housr BanjaraHyderabad', 'Housr GachibowliHyderabad · inactive']);
    await user.clear(box);
    await user.type(box, 'pune wak');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog', { name: 'Search properties' })).not.toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveTextContent('Housr Wakad|Pune');
    expect(screen.getByRole('button', { name: 'Property: Housr Wakad. Search properties' })).toHaveFocus();

    // Ctrl+K reopens with "All properties" first and the chosen one ticked
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('All properties');
    expect(screen.getByLabelText('Selected')).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}'); // All, Banjara, Koramangala
    expect(screen.getByTestId('probe')).toHaveTextContent('Housr Koramangala|Bengaluru');
    await user.keyboard('{Control>}k{/Control}{Enter}');
    expect(screen.getByTestId('probe')).toHaveTextContent('none');

    // No match, then Escape returns focus to the trigger
    await user.click(screen.getByRole('button', { name: 'Search properties' }));
    await user.type(screen.getByRole('combobox'), 'zzz');
    expect(screen.getByText('No property matches “zzz”.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search properties' })).toHaveFocus();
  });

  it('property search: a clear message when the property list cannot load', async () => {
    mockApi({ 'GET /api/properties': { status: 502, body: { error: 'Could not reach the pricing data source.' } } });
    const user = userEvent.setup();
    render(<PropertyFilterProvider><Header title="x" showSearch /></PropertyFilterProvider>);
    await user.click(screen.getByRole('button', { name: 'Search properties' }));
    expect(await screen.findByText('Could not load properties. Try again in a minute.')).toBeInTheDocument();
  });

  it('no search box unless asked for', () => {
    render(<Header title="x" />);
    expect(screen.queryByRole('button', { name: /Search properties/ })).not.toBeInTheDocument();
  });
});

describe('PropertyFilterBar', () => {
  it('shows the chosen property, links to its pages and clears the filter', async () => {
    window.sessionStorage.setItem('housr-property-filter', JSON.stringify({ name: 'Housr Wakad', city: 'Pune' }));
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<PropertyFilterProvider><PropertyFilterBar currentPage="comps" onPageChange={onPageChange} /><FilterProbe /></PropertyFilterProvider>);
    const bar = screen.getByRole('region', { name: 'Property filter' });
    expect(bar).toHaveTextContent('Only showing');
    expect(bar).toHaveTextContent('Housr Wakad · Pune');
    const pages = within(screen.getByRole('navigation', { name: 'Pages for Housr Wakad' })).getAllByRole('button');
    expect(pages.map(b => b.textContent)).toEqual(['Prices', 'Competitors', 'Reviews']);
    expect(screen.getByRole('button', { name: 'Competitors' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'Reviews' }));
    expect(onPageChange).toHaveBeenCalledWith('reviews');
    await user.click(screen.getByRole('button', { name: 'Show all properties' }));
    expect(screen.queryByRole('region', { name: 'Property filter' })).not.toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveTextContent('none');
  });
});

describe('PageIntro', () => {
  it('shows the banner and expands "How to read this page"', async () => {
    const user = userEvent.setup();
    render(<PageIntro page={PAGES.compsets} />);
    expect(screen.getByText(/are we cheaper or more expensive/)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /How to read this page/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(PAGES.compsets.takeaways.length);
  });

  it('the banner shows the property chosen in the search (room photo only when it has none)', () => {
    window.sessionStorage.setItem('housr-property-filter', JSON.stringify({ name: 'Housr Wakad', city: 'Pune' }));
    const { container, unmount } = render(<PropertyFilterProvider><PageIntro page={PAGES.compsets} /></PropertyFilterProvider>);
    const banner = () => container.querySelector<HTMLElement>('.page-banner')?.style.backgroundImage ?? '';
    expect(banner()).toContain('/brand/properties/housr-wakad.webp');
    unmount();
    window.sessionStorage.setItem('housr-property-filter', JSON.stringify({ name: 'Housr Banjara', city: 'Hyderabad' }));
    const other = render(<PropertyFilterProvider><PageIntro page={PAGES.compsets} /></PropertyFilterProvider>);
    const bg = other.container.querySelector<HTMLElement>('.page-banner')?.style.backgroundImage ?? '';
    expect(bg).not.toContain('/brand/properties/');
    expect(bg).toContain(`/brand/banners/housr-${PAGES.compsets.banner}.webp`);
    window.sessionStorage.clear();
  });

  it('every page banner shows one of the Housr room photos', () => {
    const { container, rerender } = render(<PageIntro page={PAGES.overview} />);
    for (const page of Object.values(PAGES)) {
      rerender(<PageIntro key={page.id} page={page} />);
      const banner = container.querySelector<HTMLElement>('.page-banner');
      expect(banner?.style.backgroundImage).toContain(`/brand/banners/housr-${page.banner}.webp`);
    }
  });
});

describe('Loader', () => {
  it('stays hidden for fast loads, then shows a spinner', async () => {
    const { rerender } = render(<Loader isLoading />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(await screen.findByText('Loading...')).toBeInTheDocument();
    rerender(<Loader isLoading={false} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('KPICard and DownloadButton', () => {
  it('KPICard is one labelled button', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<KPICard title="Total" value="5" icon={Building2} onClick={onClick} dataState="LIVE" trend={{ value: -3, isPositive: false }} formula="f" context="c" />);
    await user.click(screen.getByRole('button', { name: 'Total: 5. Open details' }));
    expect(onClick).toHaveBeenCalled();
    expect(screen.getByText('↓ 3% from last period')).toBeInTheDocument();
    expect(screen.getByLabelText('Data state: LIVE GOOGLE SHEETS DATA')).toBeInTheDocument();
  });

  it('DownloadButton is disabled with no rows and reports a non-numeric result', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<DownloadButton rowCount={0} onDownload={() => 1} />);
    expect(screen.getByRole('button')).toBeDisabled();
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Nothing to download for the current filters');
    rerender(<DownloadButton rowCount={2} onDownload={() => undefined} label="Export" />);
    await user.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Download started');
    rerender(<DownloadButton rowCount={1} onDownload={() => 1} label="Export" />);
    await user.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Downloaded 1 row');
  });

  it('DownloadMenu closes on outside click and on Tab, skips disabled items', async () => {
    const user = userEvent.setup();
    const a = vi.fn(() => 1);
    render(
      <div>
        <DownloadMenu align="left" items={[{ label: 'A', onSelect: a, description: 'first', disabled: true }, { label: 'B', onSelect: a }]} />
        <p>outside</p>
      </div>
    );
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toBeDisabled();
    expect(items[0]).toHaveTextContent('first · no rows');
    expect(items[1]).toHaveFocus();
    await user.click(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Download CSV/ }));
    await user.tab();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('DownloadMenu is disabled when every item is', () => {
    render(<DownloadMenu items={[{ label: 'A', onSelect: () => 0, disabled: true }]} />);
    expect(screen.getByRole('button', { name: /Download CSV/ })).toBeDisabled();
  });
});

describe('Home button', () => {
  it('goes home and starts over: all cities, all properties, tonight', async () => {
    freezeDate();
    window.sessionStorage.setItem('housr-property-filter', JSON.stringify({ name: 'Housr Wakad', city: 'Pune' }));
    window.sessionStorage.setItem('housr-city-filter', 'Pune');
    const user = userEvent.setup();
    const onHome = vi.fn();
    function Shift() {
      const stay = useStayDate();
      return <button type="button" onClick={() => stay.shiftNight(-2)}>earlier</button>;
    }
    render(
      <StayDateProvider><PropertyFilterProvider>
        <Header title="Reviews" onHome={onHome} /><Shift /><StateProbe />
      </PropertyFilterProvider></StayDateProvider>
    );
    await user.click(screen.getByRole('button', { name: 'earlier' }));
    expect(screen.getByTestId('state')).toHaveTextContent('Pune|Housr Wakad|2026-12-06|wakad|-');

    await user.click(screen.getByRole('button', { name: /^Home/ }));
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state')).toHaveTextContent('all|none|2026-12-08|wakad|sector42');

    // The logo goes home too
    await user.click(screen.getByRole('button', { name: 'Housr home' }));
    expect(onHome).toHaveBeenCalledTimes(2);
  });
});

describe('CityFilter', () => {
  it('lists the cities with how many properties each has, and narrows every page to one', async () => {
    window.sessionStorage.clear();
    const user = userEvent.setup();
    render(<StayDateProvider><PropertyFilterProvider><CityFilter /><StateProbe /></PropertyFilterProvider></StayDateProvider>);
    const group = screen.getByRole('group', { name: 'Choose a city' });
    expect(within(group).getAllByRole('button').map(b => b.textContent)).toEqual([
      'All cities 15', 'Bangalore 2', 'Gurugram 7', 'Hyderabad 4', 'Pune 1', 'Vizag 1'
    ]);
    expect(within(group).getByRole('button', { name: /All cities/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(within(group).getByRole('button', { name: /Gurugram/ }));
    expect(within(group).getByRole('button', { name: /Gurugram/ })).toHaveAttribute('aria-pressed', 'true');
    // "Gurgaon" in the sheet is the same city as "Gurugram"
    expect(screen.getByTestId('state')).toHaveTextContent(/^Gurugram\|none\|.*\|-\|sector42$/);
    expect(window.sessionStorage.getItem('housr-city-filter')).toBe('Gurugram');

    // Clicking the chosen city again shows all cities
    await user.click(within(group).getByRole('button', { name: /Gurugram/ }));
    expect(screen.getByTestId('state')).toHaveTextContent(/^all\|none\|.*\|wakad\|sector42$/);
  });

  it('a property from another city switches the city; a city clears a property elsewhere', async () => {
    window.sessionStorage.setItem('housr-city-filter', 'Gurugram');
    const user = userEvent.setup();
    function Pick() {
      const f = usePropertyFilter();
      return <button type="button" onClick={() => f.select({ name: 'Housr Wakad', city: 'Pune' })}>pick wakad</button>;
    }
    render(<StayDateProvider><PropertyFilterProvider><CityFilter /><Pick /><StateProbe /></PropertyFilterProvider></StayDateProvider>);
    await user.click(screen.getByRole('button', { name: 'pick wakad' }));
    expect(screen.getByTestId('state')).toHaveTextContent(/^Pune\|Housr Wakad\|/);
    await user.click(screen.getByRole('button', { name: /Hyderabad/ }));
    expect(screen.getByTestId('state')).toHaveTextContent(/^Hyderabad\|none\|/);
  });
});

describe('Beta and last fetched', () => {
  it('Reviews (tab) and Review charts (More) carry a Beta badge; nothing else does', async () => {
    const user = userEvent.setup();
    render(<TabBar currentPage="prices" onPageChange={() => undefined} />);
    const tabs = screen.getAllByRole('button').filter(b => b.classList.contains('main-tab') && !b.hasAttribute('aria-haspopup'));
    expect(tabs.map(t => !!t.querySelector('.beta-badge'))).toEqual([false, false, true]);
    await user.click(screen.getByRole('button', { name: /More/ }));
    const beta = within(screen.getByRole('menu')).getAllByRole('menuitem').filter(i => i.querySelector('.beta-badge'));
    expect(beta.map(i => i.querySelector('.font-semibold')?.textContent)).toEqual(['Review chartsBeta']);
  });

  it('the header shows Beta next to the title and puts the status pill in place of the clock', () => {
    render(<Header title="Reviews" beta status={<span>Last fetched 8 Dec 2026, 1:05 pm</span>} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Reviews$/);
    expect(screen.getByText('Beta')).toBeInTheDocument();
    expect(screen.getByText('Last fetched 8 Dec 2026, 1:05 pm')).toBeInTheDocument();
    expect(screen.queryByText(/^Live ·/)).not.toBeInTheDocument();
  });

  it('the Beta page banner says it is being tested', () => {
    render(<PageIntro page={PAGES.ratings} />);
    expect(screen.getByRole('note')).toHaveTextContent('This part is still being tested.');
    render(<PageIntro page={PAGES.overview} />);
    expect(screen.getAllByRole('note')).toHaveLength(1);
  });
});
