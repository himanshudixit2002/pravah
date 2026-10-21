/** Provider-neutral push vocabulary. Expo's error names are the reference set. */
export const PUSH_ERROR_CODES = [
  'DeviceNotRegistered',
  'MessageTooBig',
  'MessageRateExceeded',
  'InvalidCredentials',
  'MismatchSenderId',
  'InvalidToken',
  'Unknown',
] as const;
export type PushErrorCode = (typeof PUSH_ERROR_CODES)[number];

export function isPushErrorCode(value: unknown): value is PushErrorCode {
  return typeof value === 'string' && (PUSH_ERROR_CODES as readonly string[]).includes(value);
}

/** Errors that mean the token must be dropped rather than retried. */
export function isInvalidTokenError(code: PushErrorCode): boolean {
  return code === 'DeviceNotRegistered' || code === 'InvalidToken';
}

/** Errors worth retrying later (rate limits, unknown transport blips). */
export function isTransientPushError(code: PushErrorCode): boolean {
  return code === 'MessageRateExceeded' || code === 'Unknown';
}

export interface PushMessage {
  readonly to: string;
  readonly title: string;
  readonly body: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly priority: 'default' | 'high';
  /** Android notification channel; the app registers `default` and `urgent`. */
  readonly channelId: string;
  readonly ttlSeconds: number;
}

export type PushTicket =
  | { readonly to: string; readonly status: 'ok'; readonly id: string }
  | {
      readonly to: string;
      readonly status: 'error';
      readonly error: PushErrorCode;
      readonly message: string;
    };

export type PushReceipt =
  | { readonly id: string; readonly status: 'ok' }
  | {
      readonly id: string;
      readonly status: 'error';
      readonly error: PushErrorCode;
      readonly message: string;
    };

/** Expo accepts at most 100 messages per request and 1000 receipt ids; we stay well under the latter. */
export const PUSH_SEND_BATCH_SIZE = 100;
export const PUSH_RECEIPT_BATCH_SIZE = 300;
/** Expo asks that receipts are checked no earlier than 15 minutes after the ticket. */
export const PUSH_RECEIPT_DELAY_MS = 15 * 60 * 1000;
export const DEFAULT_PUSH_TTL_SECONDS = 24 * 60 * 60;
