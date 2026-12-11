import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StayDateProvider } from '../hooks/useStayDate';
import type { PropertyView } from '../hooks/usePricingRecords';
import type { ReviewSnapshot } from '../types/review';
import { propertyRows, reviewSnapshots } from './fixtures';

export function renderWithStay(ui: ReactElement) {
  const user = userEvent.setup();
  const result = render(<StayDateProvider>{ui}</StayDateProvider>);
  return { user, ...result };
}

/** What useProperties() hands to components. */
export function propertyViews(): PropertyView[] {
  return propertyRows().map(p => ({
    id: p.property_id,
    name: p.property_name,
    city: p.city,
    active: typeof p.is_active === 'boolean' ? p.is_active : ['true', 'yes', '1'].includes(String(p.is_active).toLowerCase()),
    housrUrl: p.housr_url ?? undefined,
    mmtUrl: p.makemytrip_url ?? undefined,
    goibiboUrl: p.goibibo_url ?? undefined,
    createdAt: p.created_at,
    updatedAt: p.updated_at
  }));
}

export function snapshotsFor(property: string): ReviewSnapshot[] {
  // Like useReviews: MakeMyTrip / Goibibo snapshots only (Google rows are stars, not reviews).
  return reviewSnapshots().filter(s => s.property === property && (s.site === 'makemytrip' || s.site === 'goibibo')) as ReviewSnapshot[];
}
