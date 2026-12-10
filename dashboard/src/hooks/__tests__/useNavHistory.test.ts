import { describe, expect, it } from 'vitest';
import { nextHistory } from '../useNavHistory';
import { PAGE_IDS, PAGES, pageFromHash } from '../../lib/pageMeta';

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
  it('every page has a label, group, description and at least one takeaway', () => {
    for (const id of PAGE_IDS) {
      const p = PAGES[id];
      expect(p.id).toBe(id);
      expect(p.label && p.title && p.group && p.description).toBeTruthy();
      expect(p.takeaways.length).toBeGreaterThan(0);
    }
  });

  it('reads the page from a hash', () => {
    expect(pageFromHash('#overview?property=A')).toBe('overview');
    expect(pageFromHash('#ratings')).toBe('ratings');
    expect(pageFromHash('#nope')).toBe('overview');
    expect(pageFromHash('')).toBe('overview');
  });
});
