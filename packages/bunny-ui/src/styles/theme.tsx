import type { ReactNode } from 'react';
import { createContext, use } from 'react';
import { colors } from './colors';

export type ThemeMode = keyof typeof colors;

export const themes = {
  light: { mode: 'light', colors: colors.light },
  dark: { mode: 'dark', colors: colors.dark },
} as const;

const ThemeContext = createContext<(typeof themes)[ThemeMode] | null>(null);

export function ThemeProvider({ mode, children }: { mode: ThemeMode; children: ReactNode }) {
  return <ThemeContext value={themes[mode]}>{children}</ThemeContext>;
}

export function useTheme() {
  const theme = use(ThemeContext);
  if (!theme) throw new Error('Bunny UI requires a ThemeProvider');
  return theme;
}
