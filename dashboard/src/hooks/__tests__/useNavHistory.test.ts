import { describe, expect, it } from 'vitest';
import { nextHistory } from '../useNavHistory';
import { FORECAST_PAGE, HOME_PAGE, MAIN_TABS, MORE_GROUPS, MORE_PAGES, PAGE_IDS, PAGES, pageFromHash } from '../../lib/pageMeta';

describe('nextHistory', () => {
  it('pushes new pages, pops on a step back, ignores repeats', () => {
    let s = ['#overview'];
    s = nextHistory(s, '#compsets');
    s = nextHistory(s, '#ratings');
    expect(s).toEqual(['#overview', '#compsets', '#ratings']);
    expect(nextHistory(s, '#ratings')).toBe(s);
    s = nextHistory(s, '#compsets');
    expect(s).toEqual(['#overview', '#compsets']);
    s = nextHistory(s, '#overview?property=X');
    expect(s).toEqual(['#overview', '#compsets', '#overview?property=X']);
  });
});

describe('pageMeta', () => {
  it('every page has a label, hint, description and at least one takeaway', () => {
    for (const id of PAGE_IDS) {
      const p = PAGES[id];
      expect(p.id).toBe(id);
      expect(p.label && p.title && p.hint && p.description).toBeTruthy();
      expect(p.takeaways.length).toBeGreaterThan(0);
    }
  });

  it('has Home, Forecast, three simple tables and every other page under More, once', () => {
    expect(MAIN_TABS).toEqual(['prices', 'comps', 'reviews']);
    expect(MAIN_TABS.map(id => PAGES[id].label)).toEqual(['Prices', 'Competitors', 'Reviews']);
    expect(MORE_PAGES).toEqual(MORE_GROUPS.flatMap(g => g.pages));
    expect([HOME_PAGE, FORECAST_PAGE, ...MAIN_TABS, ...MORE_PAGES].sort()).toEqual([...PAGE_IDS].sort());
    expect(new Set(MORE_PAGES).size).toBe(MORE_PAGES.length);
    expect(MORE_GROUPS.map(g => g.title)).toEqual(['Charts & analysis', 'Data & setup']);
  });

  it('reads the page from a hash; unknown or empty → Home', () => {
    expect(HOME_PAGE).toBe('home');
    expect(pageFromHash('#overview?property=A')).toBe('overview');
    expect(pageFromHash('#ratings')).toBe('ratings');
    expect(pageFromHash('#comps')).toBe('comps');
    expect(pageFromHash('#nope')).toBe('home');
    expect(pageFromHash('')).toBe('home');
  });
});
