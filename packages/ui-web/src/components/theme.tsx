'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { localStorageAdapter, type StorageAdapter } from '../lib/storage';
import { PREFERS_DARK_QUERY, useMediaQuery } from '../lib/use-media-query';
import { Button } from './button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from './dropdown-menu';

export type Theme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'pravah.theme';

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

interface ThemeStore {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => Theme;
  getServerSnapshot: () => Theme;
  set: (theme: Theme) => void;
}

function createThemeStore(storage: StorageAdapter, key: string, fallback: Theme): ThemeStore {
  const listeners = new Set<() => void>();
  let cached: Theme | null = null;
  const read = (): Theme => {
    if (cached === null) {
      const stored = storage.get(key);
      cached = isTheme(stored) ? stored : fallback;
    }
    return cached;
  };
  return {
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getSnapshot: read,
    getServerSnapshot: () => fallback,
    set: (theme) => {
      cached = theme;
      storage.set(key, theme);
      listeners.forEach((listener) => listener());
    },
  };
}

export interface ThemeProviderProps {
  children: ReactNode;
  /** Used until the viewer picks one. */
  defaultTheme?: Theme | undefined;
  /** Where the choice is persisted. Defaults to localStorage with an in-memory fallback. */
  storage?: StorageAdapter | undefined;
  storageKey?: string | undefined;
  /** Disable the brief transition suppression when the theme flips. */
  disableTransitionOnChange?: boolean | undefined;
}

/**
 * Applies `.dark` on `<html>`, follows the OS when `theme === 'system'`, and persists the choice.
 * The server renders the default; the client reconciles after hydration without flashing when the
 * app also sets the class in a blocking script.
 */
export function ThemeProvider({
  children,
  defaultTheme = 'system',
  storage,
  storageKey = THEME_STORAGE_KEY,
  disableTransitionOnChange = false,
}: ThemeProviderProps) {
  const [store] = useState(() =>
    createThemeStore(storage ?? localStorageAdapter(), storageKey, defaultTheme),
  );
  const theme = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const systemDark = useMediaQuery(PREFERS_DARK_QUERY);
  const resolvedTheme: ResolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const root = document.documentElement;
    const cleanup = disableTransitionOnChange ? null : suppressTransitions();
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
    root.dataset.theme = resolvedTheme;
    return cleanup ?? undefined;
  }, [resolvedTheme, disableTransitionOnChange]);

  const setTheme = useCallback((next: Theme) => store.set(next), [store]);
  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Prevents every element from transitioning colors at once while the theme flips. */
function suppressTransitions(): () => void {
  const style = document.createElement('style');
  style.appendChild(document.createTextNode('*,*::before,*::after{transition:none!important}'));
  document.head.appendChild(style);
  const timer = window.setTimeout(() => {
    style.remove();
  }, 0);
  return () => {
    window.clearTimeout(timer);
    style.remove();
  };
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within <ThemeProvider>');
  }
  return context;
}

/** Like `useTheme` but tolerates a missing provider (defaults to light). */
export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

export interface ThemeToggleLabels {
  toggle: string;
  light: string;
  dark: string;
  system: string;
}

const DEFAULT_THEME_LABELS: ThemeToggleLabels = {
  toggle: 'Change theme',
  light: 'Light',
  dark: 'Dark',
  system: 'System',
};

export interface ThemeToggleProps {
  /** `menu` offers light/dark/system; `switch` flips between light and dark. */
  variant?: 'menu' | 'switch' | undefined;
  labels?: Partial<ThemeToggleLabels> | undefined;
  className?: string | undefined;
}

export function ThemeToggle({
  variant = 'menu',
  labels: labelOverrides,
  className,
}: ThemeToggleProps) {
  const labels = mergeLabels(DEFAULT_THEME_LABELS, labelOverrides);
  const { theme, resolvedTheme, setTheme } = useTheme();
  const icon = (
    <span className="relative flex size-4 items-center justify-center">
      <Sun
        className={cn(
          'duration-base ease-emphasized absolute size-4 transition-[transform,opacity]',
          resolvedTheme === 'dark'
            ? 'scale-0 rotate-90 opacity-0'
            : 'scale-100 rotate-0 opacity-100',
        )}
      />
      <Moon
        className={cn(
          'duration-base ease-emphasized absolute size-4 transition-[transform,opacity]',
          resolvedTheme === 'dark'
            ? 'scale-100 rotate-0 opacity-100'
            : 'scale-0 -rotate-90 opacity-0',
        )}
      />
    </span>
  );
  if (variant === 'switch') {
    return (
      <Button
        variant="ghost"
        size="icon"
        className={className}
        aria-label={labels.toggle}
        aria-pressed={resolvedTheme === 'dark'}
        onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      >
        {icon}
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label={labels.toggle}>
          {icon}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          <DropdownMenuRadioItem value="light">
            <Sun /> {labels.light}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon /> {labels.dark}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor /> {labels.system}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
