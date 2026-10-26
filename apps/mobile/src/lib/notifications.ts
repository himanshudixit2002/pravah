import { isUuid, type AsyncResult, type Logger } from '@pravah/kernel';
import { type RegisterPushTokenInput } from '@pravah/notifications';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { parseDeepLink, type DeepLinkConfig, type DeepLinkTarget } from './deeplinks';
import { type KeyValueStorage } from './key-value-storage';
import { STORAGE_KEYS } from './storage-keys';

/**
 * Push notifications on the device: permission at a meaningful moment, Expo push token
 * registration and refresh through the notifications module, unregistering on sign-out, and the
 * foreground / tap handling that turns `data.deepLink` into navigation.
 */

/** Android channels the server addresses (`PushMessage.channelId` in the notifications module). */
export const NOTIFICATION_CHANNELS = {
  default: 'default',
  urgent: 'urgent',
} as const;

export type PushPermission = 'granted' | 'denied' | 'undetermined';

export interface PermissionSnapshot {
  readonly status: string;
  readonly granted: boolean;
  readonly canAskAgain: boolean;
}

/** The expo-notifications functions the app uses, injectable for tests. */
export interface PushPlatformApi {
  getPermissionsAsync(): Promise<PermissionSnapshot>;
  requestPermissionsAsync(): Promise<PermissionSnapshot>;
  getExpoPushTokenAsync(options: { projectId: string }): Promise<{ data: string }>;
  addPushTokenListener(listener: () => void): { remove(): void };
}

export const expoPushApi: PushPlatformApi = {
  getPermissionsAsync: () => Notifications.getPermissionsAsync(),
  requestPermissionsAsync: () => Notifications.requestPermissionsAsync(),
  getExpoPushTokenAsync: (options) => Notifications.getExpoPushTokenAsync(options),
  addPushTokenListener: (listener) => Notifications.addPushTokenListener(listener),
};

/** "denied" only when the system will not show the dialog again; otherwise asking still works. */
export function toPushPermission(snapshot: PermissionSnapshot): PushPermission {
  if (snapshot.granted) return 'granted';
  if (snapshot.status === 'denied' && !snapshot.canAskAgain) return 'denied';
  return 'undetermined';
}

/** After "Not now", the pre-permission card stays away for a week. */
export const PUSH_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Whether to show the in-app explanation before the system dialog. The system dialog can be shown
 * only a limited number of times, so the app asks when the value is obvious (signed in, on a
 * screen about rewards or orders) and respects a recent "Not now".
 */
export function shouldOfferPushPrompt(input: {
  readonly permission: PushPermission;
  readonly dismissedAt: number | null;
  readonly now: number;
}): boolean {
  if (input.permission !== 'undetermined') return false;
  return input.dismissedAt === null || input.now - input.dismissedAt >= PUSH_PROMPT_COOLDOWN_MS;
}

export async function readPromptDismissedAt(storage: KeyValueStorage): Promise<number | null> {
  const raw = await storage.getItem(STORAGE_KEYS.pushPromptDismissedAt);
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function recordPromptDismissed(storage: KeyValueStorage, now: number): Promise<void> {
  return storage.setItem(STORAGE_KEYS.pushPromptDismissedAt, String(now));
}

/** What a tapped notification asks for: where to go and which inbox row to mark read. */
export interface NotificationIntent {
  readonly target: DeepLinkTarget | null;
  readonly notificationId: string | null;
}

/** Reads the payload the notifications module sends (`deepLink`, `notificationId`). */
export function notificationIntentFromData(
  data: Readonly<Record<string, unknown>> | undefined,
  config: DeepLinkConfig,
): NotificationIntent {
  const deepLink = data?.deepLink;
  const notificationId = data?.notificationId;
  return {
    target: typeof deepLink === 'string' ? parseDeepLink(deepLink, config) : null,
    notificationId: isUuid(notificationId) ? notificationId : null,
  };
}

/**
 * Foreground behaviour (banner, list, sound) and the two Android channels. Channel names show in
 * Android settings, so they arrive translated.
 */
export async function configureNotificationHandling(channelNames: {
  readonly general: string;
  readonly urgent: string;
}): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: () =>
      Promise.resolve({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
  });
  await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.default, {
    name: channelNames.general,
    importance: AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNELS.urgent, {
    name: channelNames.urgent,
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
  });
}

export type PushSyncOutcome = 'registered' | 'permission-missing' | 'unavailable' | 'failed';

export interface PushRegistrarDeps {
  readonly api: PushPlatformApi;
  /** EAS project id; without it Expo cannot issue a push token. */
  readonly projectId: string | null;
  readonly platform: RegisterPushTokenInput['platform'];
  readonly deviceId: string | null;
  readonly appVersion: string | null;
  readonly storage: KeyValueStorage;
  /** `RegisterPushTokenUseCase` bound to the signed-in actor. */
  readonly register: (input: RegisterPushTokenInput) => AsyncResult<unknown>;
  /** `UnregisterPushTokenUseCase` bound to the signed-in actor. */
  readonly unregister: (input: { token: string }) => AsyncResult<unknown>;
  readonly logger: Logger;
}

/**
 * Keeps the server's `push_tokens` row in step with the device: register after permission is
 * granted (and on every launch, which also refreshes `last_seen_at`), re-register when the OS
 * rotates the token, unregister before signing out so the next user of the phone gets no pushes
 * meant for this one.
 */
export class PushRegistrar {
  constructor(private readonly deps: PushRegistrarDeps) {}

  async sync(): Promise<PushSyncOutcome> {
    const permission = toPushPermission(await this.deps.api.getPermissionsAsync());
    if (permission !== 'granted') return 'permission-missing';
    if (this.deps.projectId === null) {
      this.deps.logger.warn('push disabled: EXPO_PUBLIC_EAS_PROJECT_ID is not set');
      return 'unavailable';
    }
    let token: string;
    try {
      token = (await this.deps.api.getExpoPushTokenAsync({ projectId: this.deps.projectId })).data;
    } catch (error) {
      // Emulators without Play services and devices without network fail here; retried next launch.
      this.deps.logger.warn('expo push token unavailable', { error: String(error) });
      return 'failed';
    }
    const registered = await this.deps.register({
      token,
      platform: this.deps.platform,
      deviceId: this.deps.deviceId,
      appVersion: this.deps.appVersion,
    });
    if (!registered.ok) {
      this.deps.logger.warn('push token registration failed', { code: registered.error.code });
      return 'failed';
    }
    await this.deps.storage.setItem(STORAGE_KEYS.pushToken, token);
    return 'registered';
  }

  /** The OS may rotate the device token at any time; follow it. Returns the unsubscribe function. */
  watchTokenRotation(): () => void {
    const subscription = this.deps.api.addPushTokenListener(() => {
      void this.sync();
    });
    return () => {
      subscription.remove();
    };
  }

  /** Called before sign-out, while the session can still prove who owns the token. */
  async unregister(): Promise<void> {
    const token = await this.deps.storage.getItem(STORAGE_KEYS.pushToken);
    if (token === null) return;
    const removed = await this.deps.unregister({ token });
    if (!removed.ok) {
      this.deps.logger.warn('push token unregister failed', { code: removed.error.code });
    }
    await this.deps.storage.removeItem(STORAGE_KEYS.pushToken);
  }
}
