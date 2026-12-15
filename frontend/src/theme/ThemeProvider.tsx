import { useColorScheme } from '@mantine/hooks';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ColorScheme = 'light' | 'dark';

type Preference = ColorScheme | 'system';

interface ThemeContextValue {
  preference: Preference;
  setPreference: (scheme: Preference) => void;
  colorScheme: ColorScheme;
  toggleColorScheme: () => void;
}

const STORAGE_KEY = 'resume-pilot-color-scheme';
const ThemeContext = createContext<ThemeContextValue | null>(null);

function getInitialPreference(): Preference {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return 'system';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreference] = useState(getInitialPreference);
  const system = useColorScheme('light', { getInitialValueInEffect: false });
  const colorScheme = preference === 'system' ? system : preference;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = colorScheme;
    root.style.colorScheme = colorScheme;
    window.localStorage.setItem(STORAGE_KEY, preference);
  }, [colorScheme, preference]);

  const value = useMemo(
    () => ({
      colorScheme,
      preference, setPreference,
      toggleColorScheme: () => setPreference(colorScheme === 'light' ? 'dark' : 'light'),
    }),
    [colorScheme, preference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
