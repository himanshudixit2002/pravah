import {
  darkColors,
  lightColors,
  motion,
  nativeShadows,
  radii,
  spacing,
  typography,
  type SemanticColors,
} from './tokens';

export type ThemeMode = 'light' | 'dark';

export interface NativeTheme {
  mode: ThemeMode;
  colors: SemanticColors;
  spacing: typeof spacing;
  radii: typeof radii;
  typography: typeof typography;
  shadows: typeof nativeShadows;
  motion: typeof motion;
}

export function nativeTheme(mode: ThemeMode): NativeTheme {
  return {
    mode,
    colors: mode === 'dark' ? darkColors : lightColors,
    spacing,
    radii,
    typography,
    shadows: nativeShadows,
    motion,
  };
}
