import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

/**
 * Theme: system / light / dark.
 *
 * Three options rather than a boolean, deliberately. "System" is the correct
 * default — it respects a choice the user already made at OS level — but an
 * explicit override matters here more than in most products:
 *
 *   - photophobia is a real symptom of migraine, concussion, and several
 *     cancer treatments, and those users need dark regardless of the time of day
 *   - conversely, dark mode measurably reduces reading speed for people with
 *     astigmatism, so forcing it on everyone at night would be worse
 *
 * The choice persists in localStorage. That is safe here: it is a UI
 * preference, not identity — unlike the session, which lives on the server.
 */

type ThemeChoice = 'system' | 'light' | 'dark';

interface ThemeContextValue {
  choice: ThemeChoice;
  resolved: 'light' | 'dark';
  setChoice: (c: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);
const STORAGE_KEY = 'medconnect-theme';

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}

function systemPrefersDark() {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readStoredChoice(): ThemeChoice {
  if (typeof window === 'undefined') return 'system';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoiceState] = useState<ThemeChoice>(readStoredChoice);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  // Follow the OS live, so "system" updates when the user flips their setting
  // mid-session rather than only on reload.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolved: 'light' | 'dark' =
    choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    // Tells the browser to render native controls, scrollbars and form
    // widgets in the matching scheme. Without it you get a white scrollbar
    // against a dark page.
    root.style.colorScheme = resolved;
  }, [resolved]);

  const setChoice = useCallback((next: ThemeChoice) => {
    setChoiceState(next);
    if (next === 'system') window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, next);
  }, []);

  return (
    <ThemeContext.Provider value={{ choice, resolved, setChoice }}>
      {children}
    </ThemeContext.Provider>
  );
}
