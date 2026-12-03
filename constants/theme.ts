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
  accentText: string;
  accentFill: string;
  onAccent: string;
  goodText: string;
  warnText: string;
  badText: string;
  bronzeText: string;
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
  accentText: '#0d6b4f',
  accentFill: '#0d6b4f',
  onAccent: '#ffffff',
  goodText: '#0b7a4b',
  warnText: '#9a6200',
  badText: '#b91c1c',
  bronzeText: '#8a4b1c',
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
  accentText: '#5fd6b0',
  accentFill: '#12805f',
  onAccent: '#ffffff',
  goodText: '#4ade9c',
  warnText: '#f0b429',
  badText: '#f87171',
  bronzeText: '#e0a172',
};

export const radius = { sm: 8, md: 12, lg: 18, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

/**
 * One type scale for the whole app, so a heading looks the same wherever it
 * appears. Sizes are in points, line heights are set explicitly to keep the
 * rhythm even.
 */
export const type = {
  display: { fontSize: 26, lineHeight: 32, fontWeight: '900' as const },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '800' as const },
  section: { fontSize: 17, lineHeight: 23, fontWeight: '700' as const },
  body: { fontSize: 14, lineHeight: 21, fontWeight: '400' as const },
  bodyStrong: { fontSize: 14, lineHeight: 20, fontWeight: '600' as const },
  small: { fontSize: 13, lineHeight: 19, fontWeight: '400' as const },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: '400' as const },
  label: { fontSize: 11, lineHeight: 15, fontWeight: '700' as const },
  overline: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '700' as const,
    letterSpacing: 0.6,
  },
};

export function rankColor(index: number) {
  if (index === 0) return palette.gold;
  if (index === 1) return palette.silver;
  if (index === 2) return palette.bronze;
  return null;
}
