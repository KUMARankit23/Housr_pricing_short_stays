import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PropertyReviews } from '../reviews/PropertyReviews';
import { snapshotsFor } from '../../test/render';
import { XSS } from '../../test/fixtures';
import type { ReviewSnapshot } from '../../types/review';

describe('PropertyReviews', () => {
  it('shows a hint when there are no ratings yet', () => {
    render(<PropertyReviews snapshots={[]} />);
    expect(screen.getByText('Guest ratings appear after the next collection run.')).toBeInTheDocument();
  });

  it('shows one rating badge per site, sorted, with label and counts', () => {
    const { container } = render(<PropertyReviews snapshots={snapshotsFor('Housr Wakad')} />);
    const badges = container.querySelectorAll('span[title]');
    expect([...badges].map(b => b.textContent)).toEqual([
      'Goibibo3.1/5· 401 ratings',
      'MakeMyTrip4.2/5· Very Good· 765 ratings'
    ]);
    // tone: 4.2/5 = 84% -> mint/teal; 3.1/5 = 62% -> blush/coral
    expect(badges[1].getAttribute('style')).toContain('color: var(--brand-teal)');
    expect(badges[0].getAttribute('style')).toContain('color: var(--brand-coral)');
    expect(badges[1].getAttribute('title')).toMatch(/^MakeMyTrip · updated 8 Dec, 1:10 pm IST$/);
  });

  it('shows a dash for a missing rating', () => {
    render(<PropertyReviews snapshots={snapshotsFor('Housr Banjara')} />);
    expect(screen.getByText(/—/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument(); // no reviews to expand
  });

  it('expands and collapses the latest reviews', async () => {
    const user = userEvent.setup();
    render(<PropertyReviews snapshots={snapshotsFor('Housr Wakad')} />);
    const toggle = screen.getByRole('button', { name: /Latest reviews \(3\)/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveTextContent('Hide reviews (3)');
    const mmt = screen.getByRole('region', { name: 'MakeMyTrip reviews' });
    expect(within(mmt).getByText('Lovely stay')).toBeInTheDocument();
    expect(within(mmt).getByText('Asha · Couple · 26 Nov 2026')).toBeInTheDocument();
    expect(within(mmt).getByLabelText('5 out of 5 stars')).toBeInTheDocument();
    const gi = screen.getByRole('region', { name: 'Goibibo reviews' });
    expect(within(gi).getByText('Rating only, no comment.')).toBeInTheDocument();
    await user.click(toggle);
    expect(screen.queryByRole('region', { name: 'Goibibo reviews' })).not.toBeInTheDocument();
  });

  it('renders review text and titles as text, never as HTML (XSS)', async () => {
    const user = userEvent.setup();
    const { container } = render(<PropertyReviews snapshots={snapshotsFor('Housr Wakad')} />);
    await user.click(screen.getByRole('button', { name: /Latest reviews/ }));
    expect(screen.getByText(XSS)).toBeInTheDocument();
    expect(screen.getByText('<b>bad</b>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('handles a zero scale without dividing by zero', () => {
    const snap = { ...snapshotsFor('Housr Wakad')[0], scale: 0, rating: 4.5 } as ReviewSnapshot;
    render(<PropertyReviews snapshots={[snap]} />);
    expect(screen.getByText(/4.5\/0/)).toBeInTheDocument();
  });
});
