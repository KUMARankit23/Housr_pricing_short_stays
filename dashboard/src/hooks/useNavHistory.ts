import { useCallback, useEffect, useState } from 'react';
import { HOME_PAGE, PAGES, pageFromHash } from '../lib/pageMeta';

/**
 * In-app navigation history for the Back button. The dashboard routes by location hash, so the
 * browser's own history already holds every step; this hook only remembers which hashes were
 * visited in this tab so Back can name the previous page and knows when there is none.
 */
export function nextHistory(stack: string[], hash: string): string[] {
  if (stack[stack.length - 1] === hash) return stack;
  // Arriving at the entry before the current one = a step back (Back button or browser back).
  if (stack.length >= 2 && stack[stack.length - 2] === hash) return stack.slice(0, -1);
  return [...stack, hash];
}

export interface BackTarget {
  /** Label for the button, e.g. "Prices" */
  label: string;
  go: () => void;
}

export function useNavHistory(): BackTarget | null {
  const [stack, setStack] = useState<string[]>(() => [window.location.hash || `#${HOME_PAGE}`]);

  useEffect(() => {
    const onChange = () => setStack(current => nextHistory(current, window.location.hash || `#${HOME_PAGE}`));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const current = stack[stack.length - 1];
  const previous = stack.length >= 2 ? stack[stack.length - 2] : null;
  const goBack = useCallback(() => window.history.back(), []);
  const goHome = useCallback(() => { window.location.hash = HOME_PAGE; }, []);

  // From a detail view ("#overview?property=X") the step back closes the detail.
  if (previous) return { label: PAGES[pageFromHash(previous)].label, go: goBack };
  // Opened straight on a page or a detail view: Back leads home (the Prices tab).
  if (current.replace(/^#/, '') !== HOME_PAGE) return { label: PAGES[HOME_PAGE].label, go: goHome };
  return null;
}
