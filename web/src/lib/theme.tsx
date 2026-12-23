import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';
const KEY = 'hl-theme';
const EVENT = 'hl-theme-change';

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function savedPreference(): ThemePreference {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

const resolve = (p: ThemePreference): Theme => (p === 'system' ? systemTheme() : p);

/**
 * Light, dark or system theme. The choice is shared by every component using
 * this hook and persisted locally; "system" follows the OS setting live.
 */
export function useTheme() {
  const [preference, setPref] = useState<ThemePreference>(savedPreference);
  const [theme, setTheme] = useState<Theme>(() => resolve(savedPreference()));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const sync = () => {
      const p = savedPreference();
      setPref(p);
      setTheme(resolve(p));
    };
    const mq = window.matchMedia?.('(prefers-color-scheme: light)');
    mq?.addEventListener('change', sync);
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      mq?.removeEventListener('change', sync);
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setPreference = (p: ThemePreference) => {
    try {
      if (p === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, p);
    } catch {
      /* storage unavailable: applies for this visit only */
    }
    setPref(p);
    setTheme(resolve(p));
    window.dispatchEvent(new Event(EVENT));
  };

  return { theme, preference, setPreference, toggle: () => setPreference(theme === 'dark' ? 'light' : 'dark') };
}
