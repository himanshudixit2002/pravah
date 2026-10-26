import { ThemeProvider, ToastProvider, useTheme, type ThemePreference } from '@pravah/ui-native';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import * as Application from 'expo-application';
import { getLocales } from 'expo-localization';
import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavigationThemeProvider,
  type Theme,
} from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type i18n as I18n } from 'i18next';
import { useCallback, useMemo, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getEnv } from '../env';
import { createAppContainer, type AppContainer } from '../lib/container';
import { createI18n, detectLocale, readStoredLocale } from '../lib/i18n';
import { bindFocusManager, bindOnlineManager, createQueryClient } from '../lib/query';
import {
  persistQueryCache,
  restoreQueryCache,
  type QueryPersisterOptions,
} from '../lib/query-persister';
import { STORAGE_KEYS } from '../lib/storage-keys';
import { readThemePreference, storeThemePreference } from '../lib/theme-preference';
import { AuthProvider } from './AuthProvider';
import { ContainerProvider } from './ContainerProvider';
import { DeepLinkProvider } from './DeepLinkProvider';
import { ModeProvider } from './ModeProvider';
import { NotificationsProvider } from './NotificationsProvider';

/** Everything created once at launch, before the first screen renders (the splash covers it). */
export interface AppServices {
  readonly container: AppContainer;
  readonly queryClient: QueryClient;
  readonly i18n: I18n;
  readonly themePreference: ThemePreference;
}

/** Bump when cached query shapes change incompatibly; the app version is part of the buster too. */
const CACHE_SCHEMA_VERSION = 1;

/**
 * Launch sequence: validate the environment (fail fast), build the container, connect TanStack
 * Query to connectivity and app focus, pick the language, restore the offline cache and start
 * persisting it.
 */
export async function bootstrapApp(): Promise<AppServices> {
  const env = getEnv();
  const container = createAppContainer(env);
  const queryClient = createQueryClient();
  bindOnlineManager();
  bindFocusManager();
  const cacheBuster = `${Application.nativeApplicationVersion ?? 'dev'}:${CACHE_SCHEMA_VERSION}`;
  const persister: QueryPersisterOptions = {
    storage: container.storage,
    key: STORAGE_KEYS.queryCache,
    buster: cacheBuster,
    logger: container.logger,
  };
  const [storedLocale, themePreference] = await Promise.all([
    readStoredLocale(container.storage),
    readThemePreference(container.storage),
    restoreQueryCache(queryClient, persister),
  ]);
  persistQueryCache(queryClient, persister);
  const i18n = await createI18n(storedLocale ?? detectLocale(getLocales()));
  return { container, queryClient, i18n, themePreference };
}

/** React Navigation colours from the design tokens, so native headers and sheets match. */
function useNavigationTheme(): Theme {
  const { theme, isDark } = useTheme();
  return useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.colors.primary,
        background: theme.colors.background,
        card: theme.colors.card,
        text: theme.colors.foreground,
        border: theme.colors.border,
        notification: theme.colors.accent,
      },
    };
  }, [isDark, theme]);
}

function ThemedNavigation({ children }: { readonly children: ReactNode }) {
  const navigationTheme = useNavigationTheme();
  const { isDark } = useTheme();
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {children}
    </NavigationThemeProvider>
  );
}

/**
 * Provider order matters: gestures and safe areas wrap everything; theme and strings come before
 * any UI; the container before the session; the session before mode; mode before deep links and
 * notifications, which navigate and act for the current mode.
 */
export function AppProviders({
  services,
  children,
}: {
  readonly services: AppServices;
  readonly children: ReactNode;
}) {
  const { container, queryClient, i18n, themePreference } = services;
  const persistTheme = useCallback(
    (preference: ThemePreference) => {
      void storeThemePreference(container.storage, preference);
    },
    [container],
  );
  const clearUserCache = useCallback(() => {
    queryClient.clear();
  }, [queryClient]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider defaultPreference={themePreference} onPreferenceChange={persistTheme}>
          <I18nextProvider i18n={i18n}>
            <QueryClientProvider client={queryClient}>
              <ContainerProvider container={container}>
                <AuthProvider onSignedOut={clearUserCache}>
                  <ModeProvider>
                    <DeepLinkProvider>
                      <NotificationsProvider>
                        <ToastProvider>
                          <ThemedNavigation>{children}</ThemedNavigation>
                        </ToastProvider>
                      </NotificationsProvider>
                    </DeepLinkProvider>
                  </ModeProvider>
                </AuthProvider>
              </ContainerProvider>
            </QueryClientProvider>
          </I18nextProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
