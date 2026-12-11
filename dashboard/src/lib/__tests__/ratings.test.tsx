import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { compRatingIndex, housrRatingIndex, ratingsOf } from '../ratings';
import { SiteRatings } from '../../components/simple/SiteRatings';
import type { ReviewSnapshot } from '../../types/review';
import type { CompPrice } from '../compAnalytics';

const snap = (property: string, site: 'makemytrip' | 'goibibo', rating: number | null, updated_at: string, scale = 5): ReviewSnapshot =>
  ({ property, city: 'Pune', site, rating, scale, label: '', ratings_count: 10, reviews_count: 2, reviews: [], updated_at });

const cap = (compId: string, site: 'makemytrip' | 'goibibo', rating: number | null, capturedAt: string, checkin = '2026-12-11'): CompPrice =>
  ({ capturedAt, runId: 'r', checkin, compId, compSetId: 'A', competitor: compId, site, listed: null, afterDiscount: null,
     taxes: null, final: 1000, soldOut: false, rating, ratingsCount: 5, reviewsCount: 1 });

describe('star ratings next to property names', () => {
  it('Housr: the newest rating per website, out of 5, found by name in any case', () => {
    const index = housrRatingIndex([
      snap('Housr Wakad', 'makemytrip', 4.0, '2026-12-10T05:00:00Z'),
      snap('Housr Wakad', 'makemytrip', 4.3, '2026-12-11T05:00:00Z'),
      snap('Housr Wakad', 'goibibo', 8, '2026-12-11T05:00:00Z', 10),
      snap('HSR-1', 'goibibo', null, '2026-12-11T05:00:00Z'),
      { property: 'Housr Wakad', site: 'google', rating: 3.8, scale: 5, updated_at: '2026-12-11T06:00:00Z' }
    ]);
    expect(ratingsOf(index, ' housr wakad ')).toEqual({ makemytrip: 4.3, goibibo: 4, google: 3.8 });
    expect(ratingsOf(index, 'HSR-1')).toBeUndefined();
  });

  it('competitors: the newest captured rating per website, whatever night it was for', () => {
    const index = compRatingIndex([
      cap('C1', 'makemytrip', 3.9, '2026-12-10 10:00:00', '2026-12-20'),
      cap('C1', 'makemytrip', 4.1, '2026-12-11 10:00:00'),
      cap('C1', 'goibibo', null, '2026-12-11 11:00:00'),
      cap('C1', 'goibibo', 3.5, '2026-12-09 11:00:00')
    ]);
    expect(index.get('C1')).toEqual({ makemytrip: 4.1, goibibo: 3.5 });
  });

  it('shows "MMT ★ 4.3  Goibibo ★ 4.0" with full names for screen readers, and nothing without stars', () => {
    const { container, rerender } = render(<SiteRatings ratings={{ makemytrip: 4.25, goibibo: 4 }} />);
    expect(container.textContent).toBe('MMTMakeMyTrip4.3 out of 5 starsGoibiboGoibibo4.0 out of 5 stars');
    expect(screen.getByTitle('MakeMyTrip: 4.3 out of 5 stars')).toBeTruthy();
    rerender(<SiteRatings ratings={{ makemytrip: 4, goibibo: 4, google: 3.8 }} />);
    expect(screen.getByTitle('Google: 3.8 out of 5 stars')).toBeTruthy();
    rerender(<SiteRatings ratings={{ goibibo: 3.8 }} />);
    expect(screen.queryByTitle(/MakeMyTrip/)).toBeNull();
    rerender(<SiteRatings ratings={undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
