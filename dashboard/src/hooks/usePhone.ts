import { useSyncExternalStore } from 'react';

/** The width at and under which the phone layout is used (home.css uses the same number). */
export const PHONE_QUERY = '(max-width:860px)';

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(PHONE_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** Is the window phone-sized? Follows the window as it is resized. */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_QUERY).matches);
}
