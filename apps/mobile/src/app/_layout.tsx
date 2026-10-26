import '../global.css';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { Suspense, use, useEffect } from 'react';
import { RootErrorBoundary } from '@/components/ErrorBoundary';
import { OfflineBannerHost } from '@/components/OfflineBanner';
import { AppProviders, bootstrapApp, type AppServices } from '@/providers/AppProviders';
import { useAuth } from '@/providers/AuthProvider';
import { useMode } from '@/providers/ModeProvider';

// The splash stays until the session and mode are known, so nobody sees a screen flip.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

export { RootErrorBoundary as ErrorBoundary };

let services: Promise<AppServices> | null = null;

/** One launch per process; a failed launch can be retried from the error screen. */
function launch(): Promise<AppServices> {
  services ??= bootstrapApp().catch((error: unknown) => {
    services = null;
    throw error;
  });
  return services;
}

/**
 * Route guards: signed-out people browse the public marketplace and can open the sign-in flow;
 * signed-in people get customer or business tabs depending on the mode they chose (business only
 * with a membership). Sheets need a session; the invite sheet asks for one itself.
 */
function RootNavigator() {
  const { status } = useAuth();
  const { ready, mode } = useMode();
  const signedIn = status === 'signedIn';
  const settled = status !== 'loading' && ready;

  useEffect(() => {
    if (settled) void SplashScreen.hideAsync();
  }, [settled]);

  return (
    <OfflineBannerHost>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={signedIn && mode === 'customer'}>
          <Stack.Screen name="(customer)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && mode === 'business'}>
          <Stack.Screen name="(business)" />
        </Stack.Protected>
        <Stack.Screen name="(public)" />
        <Stack.Protected guard={status === 'signedOut' || status === 'needsTwoFactor'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen
            name="(sheets)/org-switcher"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.5, 0.9],
              sheetGrabberVisible: true,
            }}
          />
        </Stack.Protected>
        <Stack.Screen
          name="(sheets)/invite/[token]"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: 'fitToContents',
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen name="+not-found" />
      </Stack>
    </OfflineBannerHost>
  );
}

function LaunchedApp() {
  return (
    <AppProviders services={use(launch())}>
      <RootNavigator />
    </AppProviders>
  );
}

export default function RootLayout() {
  return (
    <Suspense fallback={null}>
      <LaunchedApp />
    </Suspense>
  );
}
