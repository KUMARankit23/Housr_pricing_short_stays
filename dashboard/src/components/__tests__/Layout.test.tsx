import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '../layout/Sidebar';
import { Header } from '../layout/Header';
import { Loader } from '../auth/Loader';
import { KPICard } from '../cards/KPICard';
import { DownloadButton, DownloadMenu } from '../ui/DownloadButton';
import { Building2 } from 'lucide-react';
import { mockApi } from '../../test/api';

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
    render(<Header title="Ratings & Reviews" userRole="admin" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ratings & Reviews');
    expect(screen.getByText('Guest experience')).toBeInTheDocument();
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
    expect(screen.getByText('Housr pricing intelligence workspace.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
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
