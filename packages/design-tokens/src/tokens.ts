/**
 * Pravah design tokens. One source of truth for web (Tailwind v4 `@theme`), mobile (Tailwind v3 preset
 * for NativeWind) and native code (theme object). Colors are OKLCH-derived hex so both platforms agree.
 *
 * Brand: trusted, modern, warm. Primary is a deep teal (trust, money), accent is a warm saffron
 * (celebration, rewards), success/warning/danger follow accessible contrast on both themes.
 */

export const palette = {
  teal: {
    50: '#effaf7',
    100: '#d5f2ea',
    200: '#aee4d6',
    300: '#7bcfbd',
    400: '#49b39f',
    500: '#2a9684',
    600: '#1f786b',
    700: '#1c6057',
    800: '#1a4d47',
    900: '#18403b',
    950: '#0a2521',
  },
  saffron: {
    50: '#fff8ed',
    100: '#ffefd4',
    200: '#ffdba8',
    300: '#ffc170',
    400: '#ff9c37',
    500: '#fd7f10',
    600: '#ee6406',
    700: '#c54a07',
    800: '#9c3b0e',
    900: '#7e320f',
    950: '#441705',
  },
  stone: {
    0: '#ffffff',
    50: '#fafaf9',
    100: '#f5f5f4',
    200: '#e7e5e4',
    300: '#d6d3d1',
    400: '#a8a29e',
    500: '#78716c',
    600: '#57534e',
    700: '#44403c',
    800: '#292524',
    900: '#1c1917',
    950: '#0f0d0c',
  },
  green: { 100: '#dcfce7', 500: '#22c55e', 600: '#16a34a', 700: '#15803d' },
  amber: { 100: '#fef3c7', 500: '#f59e0b', 600: '#d97706', 700: '#b45309' },
  red: { 100: '#fee2e2', 500: '#ef4444', 600: '#dc2626', 700: '#b91c1c' },
  blue: { 100: '#dbeafe', 500: '#3b82f6', 600: '#2563eb' },
} as const;

export interface SemanticColors {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  success: string;
  successForeground: string;
  warning: string;
  warningForeground: string;
  info: string;
  infoForeground: string;
  border: string;
  input: string;
  ring: string;
  sidebar: string;
  sidebarForeground: string;
  sidebarPrimary: string;
  sidebarPrimaryForeground: string;
  sidebarAccent: string;
  sidebarAccentForeground: string;
  sidebarBorder: string;
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  chart5: string;
}

export const lightColors: SemanticColors = {
  background: palette.stone[50],
  foreground: palette.stone[900],
  card: palette.stone[0],
  cardForeground: palette.stone[900],
  popover: palette.stone[0],
  popoverForeground: palette.stone[900],
  primary: palette.teal[700],
  primaryForeground: palette.stone[0],
  secondary: palette.stone[100],
  secondaryForeground: palette.stone[800],
  muted: palette.stone[100],
  mutedForeground: palette.stone[500],
  accent: palette.saffron[500],
  accentForeground: palette.stone[950],
  destructive: palette.red[600],
  destructiveForeground: palette.stone[0],
  success: palette.green[700],
  successForeground: palette.stone[0],
  warning: palette.amber[500],
  warningForeground: palette.stone[950],
  info: palette.blue[600],
  infoForeground: palette.stone[0],
  border: palette.stone[200],
  input: palette.stone[200],
  ring: palette.teal[500],
  sidebar: palette.stone[0],
  sidebarForeground: palette.stone[800],
  sidebarPrimary: palette.teal[700],
  sidebarPrimaryForeground: palette.stone[0],
  sidebarAccent: palette.stone[100],
  sidebarAccentForeground: palette.stone[900],
  sidebarBorder: palette.stone[200],
  chart1: palette.teal[500],
  chart2: palette.saffron[500],
  chart3: palette.blue[500],
  chart4: palette.green[500],
  chart5: palette.stone[400],
};

export const darkColors: SemanticColors = {
  background: palette.stone[950],
  foreground: palette.stone[100],
  card: palette.stone[900],
  cardForeground: palette.stone[100],
  popover: palette.stone[900],
  popoverForeground: palette.stone[100],
  primary: palette.teal[400],
  primaryForeground: palette.stone[950],
  secondary: palette.stone[800],
  secondaryForeground: palette.stone[100],
  muted: palette.stone[800],
  mutedForeground: palette.stone[400],
  accent: palette.saffron[400],
  accentForeground: palette.stone[950],
  destructive: palette.red[600],
  destructiveForeground: palette.stone[0],
  success: palette.green[500],
  successForeground: palette.stone[950],
  warning: palette.amber[500],
  warningForeground: palette.stone[950],
  info: palette.blue[600],
  infoForeground: palette.stone[0],
  border: palette.stone[800],
  input: palette.stone[800],
  ring: palette.teal[400],
  sidebar: palette.stone[900],
  sidebarForeground: palette.stone[200],
  sidebarPrimary: palette.teal[400],
  sidebarPrimaryForeground: palette.stone[950],
  sidebarAccent: palette.stone[800],
  sidebarAccentForeground: palette.stone[100],
  sidebarBorder: palette.stone[800],
  chart1: palette.teal[400],
  chart2: palette.saffron[400],
  chart3: palette.blue[500],
  chart4: palette.green[500],
  chart5: palette.stone[500],
};

export const typography = {
  fontFamily: {
    sans: [
      '"Inter Variable"',
      'Inter',
      'system-ui',
      '-apple-system',
      'Segoe UI',
      'Roboto',
      'sans-serif',
    ],
    display: ['"Manrope Variable"', 'Manrope', '"Inter Variable"', 'system-ui', 'sans-serif'],
    mono: [
      '"JetBrains Mono Variable"',
      '"JetBrains Mono"',
      'ui-monospace',
      'SFMono-Regular',
      'Menlo',
      'monospace',
    ],
    /** Native: Expo loads these via expo-font with the same names. */
    nativeSans: 'Inter',
    nativeDisplay: 'Manrope',
    nativeMono: 'JetBrainsMono',
  },
  /** Modular scale, 1.2 ratio, 16px base. */
  fontSize: {
    '2xs': { size: 10, lineHeight: 14, letterSpacing: 0.2 },
    xs: { size: 12, lineHeight: 16, letterSpacing: 0.1 },
    sm: { size: 14, lineHeight: 20, letterSpacing: 0 },
    base: { size: 16, lineHeight: 24, letterSpacing: 0 },
    lg: { size: 18, lineHeight: 28, letterSpacing: -0.1 },
    xl: { size: 20, lineHeight: 28, letterSpacing: -0.2 },
    '2xl': { size: 24, lineHeight: 32, letterSpacing: -0.3 },
    '3xl': { size: 30, lineHeight: 36, letterSpacing: -0.5 },
    '4xl': { size: 36, lineHeight: 40, letterSpacing: -0.7 },
    '5xl': { size: 48, lineHeight: 52, letterSpacing: -1 },
    '6xl': { size: 60, lineHeight: 64, letterSpacing: -1.5 },
    '7xl': { size: 72, lineHeight: 76, letterSpacing: -2 },
  },
  fontWeight: { regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800 },
} as const;

/** 4/8px rhythm. Keys are Tailwind-style multipliers of 4px. */
export const spacing = {
  0: 0,
  px: 1,
  0.5: 2,
  1: 4,
  1.5: 6,
  2: 8,
  2.5: 10,
  3: 12,
  3.5: 14,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
  9: 36,
  10: 40,
  11: 44,
  12: 48,
  14: 56,
  16: 64,
  20: 80,
  24: 96,
  28: 112,
  32: 128,
  36: 144,
  40: 160,
  48: 192,
  56: 224,
  64: 256,
} as const;

export const radii = {
  none: 0,
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
  xl: 16,
  '2xl': 20,
  '3xl': 28,
  full: 9999,
} as const;

export const shadows = {
  xs: '0 1px 2px 0 rgb(28 25 23 / 0.05)',
  sm: '0 1px 3px 0 rgb(28 25 23 / 0.08), 0 1px 2px -1px rgb(28 25 23 / 0.06)',
  md: '0 4px 6px -1px rgb(28 25 23 / 0.08), 0 2px 4px -2px rgb(28 25 23 / 0.06)',
  lg: '0 10px 15px -3px rgb(28 25 23 / 0.10), 0 4px 6px -4px rgb(28 25 23 / 0.06)',
  xl: '0 20px 25px -5px rgb(28 25 23 / 0.12), 0 8px 10px -6px rgb(28 25 23 / 0.06)',
  '2xl': '0 25px 50px -12px rgb(28 25 23 / 0.25)',
  glow: '0 0 0 1px rgb(42 150 132 / 0.25), 0 8px 24px -8px rgb(42 150 132 / 0.45)',
} as const;

/** Native shadow approximations (elevation + ios shadow). */
export const nativeShadows = {
  sm: {
    elevation: 1,
    shadowColor: '#1c1917',
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  md: {
    elevation: 3,
    shadowColor: '#1c1917',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  lg: {
    elevation: 6,
    shadowColor: '#1c1917',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
  },
} as const;

export const blur = { sm: 4, md: 12, lg: 24, xl: 40 } as const;

export const gradients = {
  brand: 'linear-gradient(135deg, #1f786b 0%, #2a9684 45%, #fd7f10 100%)',
  hero: 'radial-gradient(1200px 600px at 10% -10%, rgb(42 150 132 / 0.35), transparent 60%), radial-gradient(900px 500px at 100% 0%, rgb(253 127 16 / 0.28), transparent 55%)',
  card: 'linear-gradient(180deg, rgb(255 255 255 / 0.9), rgb(255 255 255 / 0.6))',
  shine: 'linear-gradient(115deg, transparent 30%, rgb(255 255 255 / 0.55) 48%, transparent 60%)',
} as const;

/** Motion tokens shared by Motion (web) and Reanimated (native). Durations in ms. */
export const motion = {
  duration: { instant: 0, fast: 150, base: 250, slow: 400, slower: 700 },
  easing: {
    standard: [0.2, 0, 0, 1] as const,
    emphasized: [0.3, 0, 0, 1] as const,
    decelerate: [0, 0, 0.2, 1] as const,
    accelerate: [0.4, 0, 1, 1] as const,
    linear: [0, 0, 1, 1] as const,
    css: {
      standard: 'cubic-bezier(0.2, 0, 0, 1)',
      emphasized: 'cubic-bezier(0.3, 0, 0, 1)',
      decelerate: 'cubic-bezier(0, 0, 0.2, 1)',
      accelerate: 'cubic-bezier(0.4, 0, 1, 1)',
    },
  },
  spring: {
    gentle: { stiffness: 120, damping: 18, mass: 1 },
    snappy: { stiffness: 260, damping: 24, mass: 0.9 },
    bouncy: { stiffness: 320, damping: 16, mass: 1 },
    stiff: { stiffness: 500, damping: 36, mass: 1 },
  },
  stagger: { tight: 30, base: 60, loose: 100 },
} as const;

export const zIndex = {
  base: 0,
  raised: 10,
  dropdown: 20,
  sticky: 30,
  overlay: 40,
  modal: 50,
  popover: 60,
  toast: 70,
  tooltip: 80,
} as const;

export const breakpoints = { sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536 } as const;

export const brand = {
  name: 'Pravah',
  tagline: 'Everything flows from one dashboard',
  personality: ['trusted', 'modern', 'warm'] as const,
  targetCustomers: ['local shops', 'cafés', 'salons', 'retailers', 'service providers'] as const,
  defaultLocale: 'en-IN',
  supportedLocales: ['en-IN', 'hi-IN'] as const,
  defaultCurrency: 'INR',
  defaultTimezone: 'Asia/Kolkata',
} as const;

export const tokens = {
  palette,
  lightColors,
  darkColors,
  typography,
  spacing,
  radii,
  shadows,
  nativeShadows,
  blur,
  gradients,
  motion,
  zIndex,
  breakpoints,
  brand,
} as const;
export type Tokens = typeof tokens;
