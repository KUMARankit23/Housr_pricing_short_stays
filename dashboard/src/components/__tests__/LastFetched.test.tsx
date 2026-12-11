import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LastFetched, newestCapture } from '../layout/LastFetched';
import { mockApi } from '../../test/api';
import { freezeDate } from '../../test/fixtures';

describe('newestCapture', () => {
  it('picks the newest time (India-time sheet strings and ISO), ignoring junk', () => {
    expect(newestCapture([])).toBeNull();
    expect(newestCapture(['nope', ''])).toBeNull();
    const ms = newestCapture(['2026-12-08 09:00:00', '2026-12-08 13:05:00', '2026-12-08T05:00:00.000Z']);
    expect(new Date(ms!).toISOString()).toBe('2026-12-08T07:35:00.000Z'); // 13:05 IST
  });
});

describe('LastFetched', () => {
  const row = (captured: string, extra: Record<string, unknown> = {}) => ({
    captured_at: captured, checkin: '2026-12-08', checkout: '2026-12-09', property: 'Housr Wakad', city: 'Pune', site: 'housr', final: 1500, sold_out: 'NO', ...extra
  });

  it('shows the date and time of the newest price, ours or a competitor’s', async () => {
    freezeDate(new Date('2026-12-08T08:00:00.000Z')); // 1:30 pm IST
    mockApi({
      'GET /api/pricing': [row('2026-12-08 12:10:00'), row('2026-12-08 11:00:00')],
      'GET /api/comp-sets': { competitors: [{ comp_id: 'A', comp_set_id: 'S', competitor: 'Hotel A', is_active: true }], rules: [{ comp_set_id: 'S', housr_property: 'Housr Wakad' }] },
      'GET /api/comp-pricing': [{ captured_at: '2026-12-08 13:05:00', checkin: '2026-12-08', comp_id: 'A', comp_set_id: 'S', competitor: 'Hotel A', site: 'makemytrip', final: 1800, sold_out: 'NO' }]
    });
    render(<LastFetched />);
    const pill = await screen.findByText(/8 Dec 2026, 1:05\s?pm/i);
    expect(pill.closest('[role="status"]')).toHaveTextContent(/Last fetched.*25 minutes ago/);
    expect(pill.closest('[role="status"]')?.querySelector('.live-dot-stale')).toBeNull();
  });

  it('turns amber when the newest price is more than 3 hours old', async () => {
    freezeDate(new Date('2026-12-08T12:00:00.000Z')); // 5:30 pm IST
    mockApi({ 'GET /api/pricing': [row('2026-12-08 12:10:00')], 'GET /api/comp-sets': { competitors: [], rules: [] }, 'GET /api/comp-pricing': [] });
    render(<LastFetched />);
    const pill = await screen.findByText(/8 Dec 2026, 12:10\s?pm/i);
    expect(pill.closest('[role="status"]')?.querySelector('.live-dot-stale')).not.toBeNull();
  });

  it('says so when nothing has been fetched', async () => {
    mockApi({ 'GET /api/pricing': [], 'GET /api/comp-sets': { competitors: [], rules: [] }, 'GET /api/comp-pricing': [] });
    render(<LastFetched />);
    expect(await screen.findByText('Not fetched yet')).toBeInTheDocument();
  });
});
