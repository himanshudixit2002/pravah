import { nativeTheme, type NativeTheme, type ThemeMode } from '@pravah/design-tokens';
import { colorScheme as nativeWindColorScheme } from 'nativewind';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme as useSystemColorScheme } from 'react-native';
import { ReducedMotionContext, useReducedMotionSubscription } from '../hooks/useReducedMotion';
import { resolveThemeMode, type ThemePreference } from '../lib/theme';

export interface ThemeContextValue {
  /** Token object for the active mode: colors, spacing, radii, typography, shadows, motion. */
  readonly theme: NativeTheme;
  readonly mode: ThemeMode;
  readonly isDark: boolean;
  /** What the person chose; `system` follows the OS. */
  readonly preference: ThemePreference;
  readonly setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  readonly children: ReactNode;
  /** Controlled preference. When omitted the provider manages it, starting from `defaultPreference`. */
  readonly preference?: ThemePreference | undefined;
  readonly defaultPreference?: ThemePreference;
  /** Called whenever `setPreference` runs, so the app can persist the choice. */
  readonly onPreferenceChange?: ((preference: ThemePreference) => void) | undefined;
}

/**
 * Resolves the theme from the system scheme or an override, keeps NativeWind's `dark:` variants in
 * sync and subscribes once to the reduce-motion setting for every component below it.
 */
export function ThemeProvider({
  children,
  preference,
  defaultPreference = 'system',
  onPreferenceChange,
}: ThemeProviderProps) {
  const [internal, setInternal] = useState<ThemePreference>(defaultPreference);
  const effectivePreference = preference ?? internal;
  const systemScheme = useSystemColorScheme();
  const mode = resolveThemeMode(effectivePreference, systemScheme);
  const reducedMotion = useReducedMotionSubscription(true);

  useEffect(() => {
    nativeWindColorScheme.set(effectivePreference);
  }, [effectivePreference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: nativeTheme(mode),
      mode,
      isDark: mode === 'dark',
      preference: effectivePreference,
      setPreference: (next) => {
        setInternal(next);
        onPreferenceChange?.(next);
      },
    }),
    [mode, effectivePreference, onPreferenceChange],
  );

  return (
    <ThemeContext.Provider value={value}>
      <ReducedMotionContext.Provider value={reducedMotion}>
        {children}
      </ReducedMotionContext.Provider>
    </ThemeContext.Provider>
  );
}

/**
 * The active theme. Works without a provider too (follows the system, cannot be overridden), which
 * keeps single components renderable in tests and previews.
 */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  const systemScheme = useSystemColorScheme();
  return useMemo<ThemeContextValue>(() => {
    if (context) return context;
    const mode = resolveThemeMode('system', systemScheme);
    return {
      theme: nativeTheme(mode),
      mode,
      isDark: mode === 'dark',
      preference: 'system',
      setPreference: () => undefined,
    };
  }, [context, systemScheme]);
}
