export type ThemeMode = 'light' | 'dark';

/**
 * Palette taken from the Rougely logo: a near-black slate with a deep
 * forest-green frame, a teal-green accent and a silver wordmark.
 */
export const palette = {
  accent: '#25b487',
  accentSoft: '#dcf5ec',
  accentDark: '#0d6b4f',
  gold: '#d4a017',
  silver: '#8f9aa6',
  bronze: '#b06c3b',
  green: '#12a06a',
  red: '#dc2626',
  blue: '#2563eb',
  amber: '#f59e0b',
};

export type ThemeColors = {
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  border: string;
  shadow: string;
  isDark: boolean;
};

export const lightColors: ThemeColors = {
  bg: '#f1f6f4',
  surface: '#ffffff',
  surfaceAlt: '#e9f2ee',
  text: '#0a1613',
  textMuted: '#5b7a70',
  border: '#d7e7e0',
  shadow: '#0a1613',
  isDark: false,
};

export const darkColors: ThemeColors = {
  bg: '#050d0b',
  surface: '#0d1915',
  surfaceAlt: '#132320',
  text: '#e8f3ef',
  textMuted: '#8aa8a0',
  border: '#1d3730',
  shadow: '#000000',
  isDark: true,
};

export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

export function rankColor(index: number) {
  if (index === 0) return palette.gold;
  if (index === 1) return palette.silver;
  if (index === 2) return palette.bronze;
  return null;
}
