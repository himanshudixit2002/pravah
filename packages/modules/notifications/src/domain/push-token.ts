import { err, ok, type Result, type UserId } from '@pravah/kernel';
import { NotificationErrors } from './errors';
import { type PushTokenId } from './ids';

export const PUSH_PLATFORMS = ['android', 'ios', 'web'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export function isPushPlatform(value: unknown): value is PushPlatform {
  return typeof value === 'string' && (PUSH_PLATFORMS as readonly string[]).includes(value);
}

/** Expo issues `ExponentPushToken[...]` (and the older `ExpoPushToken[...]`) for Android and iOS. */
export const EXPO_PUSH_TOKEN_PATTERN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,128}\]$/;

export const MAX_PUSH_TOKEN_LENGTH = 512;

/** A device registered for push. One token belongs to exactly one user at a time. */
export interface PushToken {
  readonly id: PushTokenId;
  readonly userId: UserId;
  readonly token: string;
  readonly platform: PushPlatform;
  readonly deviceId: string | null;
  readonly appVersion: string | null;
  readonly lastSeenAt: Date;
  /** Set on logout or when the provider reports `DeviceNotRegistered`. */
  readonly invalidatedAt: Date | null;
  readonly createdAt: Date;
}

export function isActiveToken(token: Pick<PushToken, 'invalidatedAt'>): boolean {
  return token.invalidatedAt === null;
}

/**
 * Normalises and validates a token for its platform. Mobile tokens must be Expo tokens; web tokens
 * only need to be printable because the web push provider is not wired yet.
 * TODO(later-web-push): validate Web Push subscriptions once the adapter exists.
 */
export function validatePushToken(raw: string, platform: PushPlatform): Result<string> {
  const token = raw.trim();
  if (token.length === 0 || token.length > MAX_PUSH_TOKEN_LENGTH) {
    return err(NotificationErrors.InvalidPushToken({ platform, reason: 'length' }));
  }
  if (platform !== 'web' && !EXPO_PUSH_TOKEN_PATTERN.test(token)) {
    return err(NotificationErrors.InvalidPushToken({ platform, reason: 'not an Expo push token' }));
  }
  return ok(token);
}
