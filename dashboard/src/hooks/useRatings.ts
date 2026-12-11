import { useCallback, useMemo } from 'react';
import { useReviews } from './useReviews';
import { housrRatingIndex, ratingsOf } from '../lib/ratings';

/** The latest MakeMyTrip / Goibibo / Google stars of each Housr property (refreshed with the reviews, every 5 min). */
export function useHousrRatings() {
  const { ratings } = useReviews();
  const index = useMemo(() => housrRatingIndex(ratings), [ratings]);
  return useCallback((name: string) => ratingsOf(index, name), [index]);
}
