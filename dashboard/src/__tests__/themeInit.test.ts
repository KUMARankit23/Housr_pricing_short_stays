import { describe, expect, it } from 'vitest';
import themeInit from '../../public/theme-init.js?raw';

// public/theme-init.js runs before React to avoid a flash of the wrong theme.
// It must read the same storage key that useTheme writes ("housr-theme").
const run = () => new Function(themeInit)();

describe('theme-init.js', () => {
  it('applies the theme saved by useTheme before React loads', () => {
    window.localStorage.setItem('housr-theme', 'dark');
    run();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('defaults to light', () => {
    run();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});
