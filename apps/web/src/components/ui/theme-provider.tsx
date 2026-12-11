'use client';

import * as React from 'react';

const THEME_STORAGE_KEY = 'dc_console_theme';

type Theme = 'light' | 'dark';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = React.createContext<ThemeContextValue>({
  theme: 'dark',
  toggleTheme: () => {},
  setTheme: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, storeTheme] = React.useState<Theme>('dark');

  const setTheme = React.useCallback((value: Theme) => {
    document.documentElement.classList.toggle('dark', value === 'dark');
    storeTheme(value);
    try { localStorage.setItem(THEME_STORAGE_KEY, value); } catch { /* Storage may be unavailable. */ }
  }, []);

  React.useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(THEME_STORAGE_KEY); } catch { /* Use the default. */ }
    const initial = saved === 'light' || saved === 'dark'
      ? saved
      : document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    setTheme(initial);
  }, [setTheme]);

  const toggleTheme = React.useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [setTheme, theme]);

  return <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return React.useContext(ThemeContext);
}
