import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '../layout/Sidebar';
import { Header } from '../layout/Header';
import { PageIntro } from '../layout/PageIntro';
import { PAGES } from '../../lib/pageMeta';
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

describe('Sidebar', () => {
  it('opens the mobile drawer, traps focus, closes on Escape and restores focus', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Sidebar currentPage="overview" onPageChange={onPageChange} />);
    const open = screen.getByRole('button', { name: 'Open navigation' });
    await user.click(open);
    const drawer = screen.getByRole('dialog', { name: 'Primary navigation' });
    expect(open).toHaveAttribute('aria-expanded', 'true');
    const links = within(drawer).getAllByRole('button').filter(b => b.hasAttribute('data-page-link'));
    expect(links[0]).toHaveFocus();
    // Shift+Tab from the first focusable wraps to the last
    within(drawer).getAllByRole('button', { name: 'Close navigation' })[0].focus();
    await user.tab({ shift: true });
    expect(links[links.length - 1]).toHaveFocus();
    await user.tab();
    expect(within(drawer).getByRole('button', { name: 'Close navigation' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();
  });

  it('navigates from the drawer and closes it', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(<Sidebar currentPage="overview" onPageChange={onPageChange} />);
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ratings & Reviews' }));
    expect(onPageChange).toHaveBeenCalledWith('ratings');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open navigation' }));
    await user.click(screen.getAllByRole('button', { name: 'Close navigation' })[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('collapses the desktop sidebar and remembers it', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Sidebar currentPage="pricing" onPageChange={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(window.localStorage.getItem('housr-sidebar-collapsed')).toBe('true');
    unmount();
    render(<Sidebar currentPage="pricing" onPageChange={() => undefined} />);
    const expand = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    const nav = screen.getByRole('complementary', { name: 'Primary navigation' });
    expect(within(nav).getByRole('button', { name: 'Property Pricing' })).toHaveAttribute('title', 'Property Pricing');
  });
});

describe('Header', () => {
  it('shows one h1, the role, and toggles the theme', async () => {
    const user = userEvent.setup();
    render(<Header title="Ratings & Reviews" eyebrow="Portfolio" userRole="admin" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ratings & Reviews');
    expect(screen.getByText('Portfolio')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    expect(screen.getByText('Role: admin')).toBeInTheDocument();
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
    expect(screen.getByText('Workspace')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});

describe('Header back and property search', () => {
  it('Back names the previous page and calls it', async () => {
    const user = userEvent.setup();
    const go = vi.fn();
    render(<Header title="Comp Sets" eyebrow="Pricing" back={{ label: 'Overview', go }} />);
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
    render(<PropertyFilterProvider><PropertyFilterBar currentPage="compsets" onPageChange={onPageChange} /><FilterProbe /></PropertyFilterProvider>);
    const bar = screen.getByRole('region', { name: 'Property filter' });
    expect(bar).toHaveTextContent('Showing only');
    expect(bar).toHaveTextContent('Housr Wakad · Pune');
    const pages = within(screen.getByRole('navigation', { name: 'Pages for Housr Wakad' })).getAllByRole('button');
    expect(pages.map(b => b.textContent)).toEqual(['Overview', 'Property Pricing', 'Pricing Intelligence', 'Comp Sets', 'Historical Analytics', 'Ratings & Reviews', 'Property Management', 'Collection Logs']);
    expect(screen.getByRole('button', { name: 'Comp Sets' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'Ratings & Reviews' }));
    expect(onPageChange).toHaveBeenCalledWith('ratings');
    await user.click(screen.getByRole('button', { name: 'Show all properties' }));
    expect(screen.queryByRole('region', { name: 'Property filter' })).not.toBeInTheDocument();
    expect(screen.getByTestId('probe')).toHaveTextContent('none');
  });
});

describe('PageIntro', () => {
  it('shows the banner and expands the key takeaways', async () => {
    const user = userEvent.setup();
    render(<PageIntro page={PAGES.compsets} />);
    expect(screen.getByText(/how each Housr property is priced/)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: /Key takeaways/ });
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
