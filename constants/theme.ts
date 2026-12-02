export type ThemeMode = 'light' | 'dark';

export const palette = {
  accent: '#e11d48',
  accentSoft: '#ffe4e6',
  accentDark: '#9f1239',
  gold: '#d4a017',
  silver: '#8f9aa6',
  bronze: '#b06c3b',
  green: '#16a34a',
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
  bg: '#f4f6fa',
  surface: '#ffffff',
  surfaceAlt: '#eef1f6',
  text: '#0f172a',
  textMuted: '#64748b',
  border: '#e2e8f0',
  shadow: '#0f172a',
  isDark: false,
};

export const darkColors: ThemeColors = {
  bg: '#0b1020',
  surface: '#141a2e',
  surfaceAlt: '#1c2439',
  text: '#f1f5f9',
  textMuted: '#94a3b8',
  border: '#26314a',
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
