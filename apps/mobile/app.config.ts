import { type ConfigContext, type ExpoConfig } from 'expo/config';

/**
 * Expo app config. Values that differ per environment come from EAS build profiles (`eas.json`
 * `env`) or `.env.local`; nothing secret lives here. Android is the release target, iOS stays
 * buildable.
 */

const BUNDLE_ID = 'in.pravah.app';
const SCHEME = 'pravah';
/** palette.teal[600] and teal[950] from @pravah/design-tokens (config files cannot import TS). */
const BRAND_TEAL = '#1f786b';
const BRAND_TEAL_DARK = '#0a2521';

/** Blank strings count as unset, so `.env.local` can list every key without values. */
function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

/**
 * Universal links: only an https web origin can be verified by Android App Links and iOS
 * associated domains, so a local `http://localhost` APP_URL adds none.
 */
function appLinkHost(appUrl: string | undefined): string | null {
  if (appUrl === undefined) return null;
  try {
    const url = new URL(appUrl);
    return url.protocol === 'https:' ? url.host : null;
  } catch {
    return null;
  }
}

/** Web paths the app opens directly (kept in sync with `src/lib/deeplinks.ts`). */
const APP_LINK_PATH_PREFIXES = ['/b/', '/draws/', '/search', '/claim', '/invite/'];

export default ({ config }: ConfigContext): ExpoConfig => {
  const easProjectId = readEnv('EXPO_PUBLIC_EAS_PROJECT_ID');
  const linkHost = appLinkHost(readEnv('EXPO_PUBLIC_APP_URL'));
  // The Expo account that owns the EAS project; set in CI, not needed for local builds.
  const owner = readEnv('EXPO_OWNER');
  const version = '0.1.0';

  return {
    ...config,
    name: 'Pravah',
    slug: 'pravah',
    ...(owner ? { owner } : {}),
    version,
    scheme: SCHEME,
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    icon: './assets/images/icon.png',
    // OTA updates must never reach a binary whose native code differs: one runtime per app version.
    runtimeVersion: { policy: 'appVersion' },
    updates: easProjectId
      ? { url: `https://u.expo.dev/${easProjectId}`, fallbackToCacheTimeout: 0 }
      : { enabled: false },
    ios: {
      bundleIdentifier: BUNDLE_ID,
      supportsTablet: true,
      config: { usesNonExemptEncryption: false },
      ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
    },
    android: {
      package: BUNDLE_ID,
      adaptiveIcon: {
        backgroundColor: BRAND_TEAL,
        foregroundImage: './assets/images/adaptive-icon-foreground.png',
        monochromeImage: './assets/images/adaptive-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      // The camera is used for barcodes only; the microphone permission would be a false promise.
      blockedPermissions: ['android.permission.RECORD_AUDIO'],
      ...(linkHost
        ? {
            intentFilters: [
              {
                action: 'VIEW',
                autoVerify: true,
                data: APP_LINK_PATH_PREFIXES.map((pathPrefix) => ({
                  scheme: 'https',
                  host: linkHost,
                  pathPrefix,
                })),
                category: ['BROWSABLE', 'DEFAULT'],
              },
            ],
          }
        : {}),
    },
    web: {
      output: 'single',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      'expo-router',
      [
        'expo-splash-screen',
        {
          backgroundColor: BRAND_TEAL,
          image: './assets/images/splash-icon.png',
          imageWidth: 160,
          resizeMode: 'contain',
          dark: { backgroundColor: BRAND_TEAL_DARK, image: './assets/images/splash-icon.png' },
        },
      ],
      [
        'expo-notifications',
        {
          icon: './assets/images/notification-icon.png',
          color: BRAND_TEAL,
          defaultChannel: 'default',
        },
      ],
      [
        'expo-camera',
        {
          cameraPermission:
            'Pravah uses the camera to scan invoice, voucher and product QR codes and barcodes.',
          microphonePermission: false,
          recordAudioAndroid: false,
        },
      ],
      // Sessions live in SecureStore; Android backup must exclude them (the key cannot be restored).
      ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'Pravah uses your location to show businesses and offers near you.',
        },
      ],
      ['expo-localization', { supportedLocales: ['en-IN', 'hi-IN'] }],
      'expo-updates',
      [
        'expo-build-properties',
        {
          // The Android levels React Native 0.88 (Expo SDK 58) ships with, pinned so a template
          // change never moves them silently.
          android: {
            compileSdkVersion: 37,
            targetSdkVersion: 36,
            minSdkVersion: 24,
            buildToolsVersion: '37.0.0',
          },
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      ...config.extra,
      eas: easProjectId ? { projectId: easProjectId } : {},
    },
  };
};
