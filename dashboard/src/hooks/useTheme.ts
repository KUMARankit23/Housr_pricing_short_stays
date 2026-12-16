import { useEffect, useState } from 'react';
import { embedConfig } from '../lib/embed';

type ThemePreference = 'system' | 'light' | 'dark';
type Theme = Exclude<ThemePreference, 'system'>;

const STORAGE_KEY = 'housr-theme';

function readPreference(): ThemePreference {
  // Inside the founder dashboard's frame the address (or the parent) says which theme.
  const embedded = embedConfig().theme;
  if (embedded) return embedded;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'light';
  } catch (error) {
    console.warn('Unable to read the saved theme preference.', error);
    return 'light';
  }
}

export function useTheme() {
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference);
  const [systemTheme, setSystemTheme] = useState<Theme>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  );
  const theme: Theme = preference === 'system' ? systemTheme : preference;

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };

    mediaQuery.addEventListener('change', updateSystemTheme);
    return () => mediaQuery.removeEventListener('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  const setPreference = (nextPreference: ThemePreference) => {
    setPreferenceState(nextPreference);
    try {
      if (nextPreference === 'system') {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, nextPreference);
      }
    } catch (error) {
      console.warn('Unable to save the theme preference.', error);
    }
  };

  const toggleTheme = () => {
    setPreference(theme === 'dark' ? 'light' : 'dark');
  };

  return { theme, preference, setPreference, toggleTheme };
}
