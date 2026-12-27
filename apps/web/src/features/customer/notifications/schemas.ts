import { isValidTimezone, PreferenceDtoSchema } from '@pravah/notifications';
import { z } from 'zod';
import { CUSTOMER_CATEGORIES } from './model';

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

const ChannelTogglesSchema = z
  .object({ inApp: z.boolean(), push: z.boolean(), email: z.boolean() })
  .refine((toggles) => toggles.inApp || (!toggles.push && !toggles.email), {
    message: 'CHANNEL_NEEDS_INBOX',
    path: ['inApp'],
  });

/**
 * The account's notification settings: channels per category, one quiet-hours window and its time
 * zone. The rules mirror the notifications domain (push and email need the inbox on; quiet hours
 * are `HH:MM`, start differs from end and may cross midnight; the zone is IANA).
 */
export const NotificationPreferencesFormSchema = z
  .object({
    categories: z.record(z.enum(CUSTOMER_CATEGORIES), ChannelTogglesSchema),
    quietHours: z.object({
      enabled: z.boolean(),
      start: z.string().regex(TIME_OF_DAY, 'TIME_INVALID'),
      end: z.string().regex(TIME_OF_DAY, 'TIME_INVALID'),
    }),
    timezone: z.string().refine((zone) => isValidTimezone(zone), 'TIMEZONE_INVALID'),
  })
  .refine(
    (values) => !values.quietHours.enabled || values.quietHours.start !== values.quietHours.end,
    { message: 'QUIET_HOURS_SAME', path: ['quietHours', 'end'] },
  );
export type NotificationPreferencesFormValues = z.input<typeof NotificationPreferencesFormSchema>;

/** What the Server Action accepts: the module's own preference contract, customer categories only. */
export const UpdateCustomerPreferencesSchema = z.object({
  preferences: z
    .array(PreferenceDtoSchema.extend({ category: z.enum(CUSTOMER_CATEGORIES) }))
    .min(1)
    .max(CUSTOMER_CATEGORIES.length),
});
