import { defineError } from '@pravah/kernel';

/** Stable error codes for this module; the UI translates them. */
export const NotificationErrors = {
  TemplateNotFound: defineError(
    'NOTIFICATION_TEMPLATE_NOT_FOUND',
    'This notification template does not exist',
  ),
  InvalidTemplateParams: defineError(
    'NOTIFICATION_TEMPLATE_PARAMS_INVALID',
    'The notification parameters are invalid',
  ),
  InvalidPushToken: defineError(
    'NOTIFICATION_PUSH_TOKEN_INVALID',
    'The push token is not a valid device token',
  ),
  PushSendFailed: defineError(
    'NOTIFICATION_PUSH_SEND_FAILED',
    'Push notifications could not be sent right now',
  ),
  ReceiptFetchFailed: defineError(
    'NOTIFICATION_RECEIPT_FETCH_FAILED',
    'Push receipts could not be fetched right now',
  ),
  ProviderNotConfigured: defineError(
    'NOTIFICATION_PROVIDER_NOT_CONFIGURED',
    'This messaging provider is not configured',
  ),
  InvalidQuietHours: defineError(
    'NOTIFICATION_QUIET_HOURS_INVALID',
    'Quiet hours must be HH:MM times with both a start and an end',
  ),
  InvalidTimezone: defineError('NOTIFICATION_TIMEZONE_INVALID', 'Unknown time zone'),
  InvalidPreference: defineError(
    'NOTIFICATION_PREFERENCE_INVALID',
    'Push and email need the in-app inbox enabled for the category',
  ),
  NoRecipients: defineError('NOTIFICATION_NO_RECIPIENTS', 'Nobody to notify'),
} as const;
