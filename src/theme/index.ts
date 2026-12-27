import { Category } from '../types';

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceSecondary: string;
  surfaceElevated: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderSubtle: string;
  primary: string;
  primaryDark: string;
  primarySoft: string;
  primaryText: string;
  accent: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  coral: string;
  coralSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  tabBarBackground: string;
  tabBarBorder: string;
  inputBackground: string;
  shadowColor: string;
}

export const LightColors: ThemeColors = {
  background: '#E9ECEF',
  surface: '#FFFFFF',
  surfaceSecondary: '#F3F5F4',
  surfaceElevated: '#FFFFFF',
  text: '#252B27',
  textSecondary: '#4E5751',
  textMuted: '#737D76',
  border: '#DDE2E0',
  borderSubtle: '#ECEFED',
  primary: '#168A45',
  primaryDark: '#116B37',
  primarySoft: '#E5F5E9',
  primaryText: '#FFFFFF',
  accent: '#168A45',
  success: '#168A45',
  successSoft: '#E5F5E9',
  warning: '#B45309',
  warningSoft: '#FEF3C7',
  coral: '#C93A3A',
  coralSoft: '#FEECEC',
  danger: '#C93A3A',
  dangerSoft: '#FEECEC',
  info: '#1D4ED8',
  infoSoft: '#DBEAFE',
  tabBarBackground: '#FFFFFF',
  tabBarBorder: '#DDE2E0',
  inputBackground: '#F3F5F4',
  shadowColor: '#1B221D',
};

export const DarkColors: ThemeColors = {
  background: '#111613',
  surface: '#1A211D',
  surfaceSecondary: '#232B26',
  surfaceElevated: '#1F2722',
  text: '#F1F5F2',
  textSecondary: '#C5CFC8',
  textMuted: '#8E9992',
  border: '#2D3731',
  borderSubtle: '#232B26',
  primary: '#22A858',
  primaryDark: '#168A45',
  primarySoft: '#163322',
  primaryText: '#FFFFFF',
  accent: '#22A858',
  success: '#22A858',
  successSoft: '#163322',
  warning: '#F59E0B',
  warningSoft: '#3B2806',
  coral: '#F87171',
  coralSoft: '#3D1A1A',
  danger: '#F87171',
  dangerSoft: '#3D1A1A',
  info: '#60A5FA',
  infoSoft: '#1E3A5F',
  tabBarBackground: '#1A211D',
  tabBarBorder: '#2D3731',
  inputBackground: '#232B26',
  shadowColor: '#000000',
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export const Typography = {
  hero: {
    fontSize: 30,
    fontWeight: '800' as const,
    letterSpacing: -0.6,
  },
  h1: {
    fontSize: 22,
    fontWeight: '700' as const,
    letterSpacing: -0.3,
  },
  h2: {
    fontSize: 18,
    fontWeight: '700' as const,
    letterSpacing: -0.2,
  },
  h3: {
    fontSize: 15,
    fontWeight: '600' as const,
  },
  body: {
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 20,
  },
  bodyMedium: {
    fontSize: 14,
    fontWeight: '500' as const,
    lineHeight: 20,
  },
  caption: {
    fontSize: 12,
    fontWeight: '500' as const,
    lineHeight: 16,
  },
  micro: {
    fontSize: 11,
    fontWeight: '600' as const,
    letterSpacing: 0.2,
  },
};

export const CategoryColors: Record<Category, string> = {
  Food: '#168A45',
  Grocery: '#F59E0B',
  Travel: '#0EA5E9',
  Shopping: '#2563EB',
  Entertainment: '#EC4899',
  Rent: '#6366F1',
  Utilities: '#8B5CF6',
  Others: '#94A3B8',
};

export const ALL_CATEGORIES: Category[] = [
  'Food',
  'Grocery',
  'Travel',
  'Shopping',
  'Entertainment',
  'Rent',
  'Utilities',
  'Others',
];
