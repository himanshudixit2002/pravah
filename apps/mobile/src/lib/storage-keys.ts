/**
 * Every AsyncStorage key the app writes, in one place so a sign-out can clear user data and a
 * rename is a single edit. Session tokens are not here: they live in SecureStore (ADR-0013).
 */
export const STORAGE_KEYS = {
  /** Persisted TanStack Query cache (offline-tolerant reads). */
  queryCache: 'pravah.query-cache.v1',
  /** Customer or business mode plus the active organization. */
  mode: 'pravah.mode.v1',
  /** Language chosen in settings; absent means "follow the device". */
  locale: 'pravah.locale.v1',
  /** Light, dark or system. */
  theme: 'pravah.theme.v1',
  /** When the notification pre-permission card was last dismissed. */
  pushPromptDismissedAt: 'pravah.push.prompt-dismissed-at.v1',
  /** The Expo push token registered for the signed-in user, needed to unregister on sign-out. */
  pushToken: 'pravah.push.token.v1',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

/** Keys that hold one person's data and are wiped on sign-out (preferences such as theme stay). */
export const USER_SCOPED_KEYS: readonly StorageKey[] = [
  STORAGE_KEYS.queryCache,
  STORAGE_KEYS.mode,
  STORAGE_KEYS.pushToken,
];
