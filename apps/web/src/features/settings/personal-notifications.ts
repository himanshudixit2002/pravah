import { type PreferenceDto } from '@pravah/notifications';
import { z } from 'zod';

/**
 * The member's own notification choices for the categories a business account receives. The
 * notifications module stores one row per category; the form edits them as a matrix plus one
 * quiet-hours window applied to every business category.
 */
export const BUSINESS_CATEGORIES = [
  'orders',
  'claims',
  'inventory',
  'invoices',
  'plan',
  'team',
  'security',
] as const;
export type BusinessCategory = (typeof BUSINESS_CATEGORIES)[number];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const ChannelsSchema = z.object({ inApp: z.boolean(), push: z.boolean(), email: z.boolean() });

const categoriesShape = Object.fromEntries(
  BUSINESS_CATEGORIES.map((category) => [category, ChannelsSchema]),
) as Record<BusinessCategory, typeof ChannelsSchema>;

export const PersonalNotificationsSchema = z
  .object({
    categories: z.object(categoriesShape),
    quietHours: z.object({
      enabled: z.boolean(),
      start: z.string(),
      end: z.string(),
    }),
  })
  .superRefine((value, ctx) => {
    if (!value.quietHours.enabled) return;
    for (const key of ['start', 'end'] as const) {
      if (!TIME.test(value.quietHours[key])) {
        ctx.addIssue({ code: 'custom', path: ['quietHours', key], message: 'TIME_INVALID' });
      }
    }
    if (value.quietHours.start === value.quietHours.end) {
      ctx.addIssue({ code: 'custom', path: ['quietHours', 'end'], message: 'QUIET_HOURS_EMPTY' });
    }
  });
export type PersonalNotificationsValues = z.infer<typeof PersonalNotificationsSchema>;

const DEFAULT_QUIET_HOURS = { start: '22:00', end: '07:00' } as const;

export function toPersonalValues(
  preferences: readonly PreferenceDto[],
): PersonalNotificationsValues {
  const byCategory = new Map(preferences.map((preference) => [preference.category, preference]));
  const categories = Object.fromEntries(
    BUSINESS_CATEGORIES.map((category) => {
      const preference = byCategory.get(category);
      return [
        category,
        {
          inApp: preference?.inApp ?? true,
          push: preference?.push ?? true,
          email: preference?.email ?? false,
        },
      ];
    }),
  ) as PersonalNotificationsValues['categories'];
  const quiet = BUSINESS_CATEGORIES.map((category) => byCategory.get(category)).find(
    (preference) => preference?.quietHoursStart && preference.quietHoursEnd,
  );
  return {
    categories,
    quietHours: {
      enabled: quiet !== undefined,
      start: quiet?.quietHoursStart ?? DEFAULT_QUIET_HOURS.start,
      end: quiet?.quietHoursEnd ?? DEFAULT_QUIET_HOURS.end,
    },
  };
}

/**
 * Back to one `PreferenceDto` per business category. The inbox is the master switch: with it off,
 * push and email are off too (the module refuses the combination).
 */
export function toPreferenceDtos(
  values: PersonalNotificationsValues,
  timezone: string,
): PreferenceDto[] {
  return BUSINESS_CATEGORIES.map((category) => {
    const channels = values.categories[category];
    return {
      category,
      inApp: channels.inApp,
      push: channels.inApp && channels.push,
      email: channels.inApp && channels.email,
      quietHoursStart: values.quietHours.enabled ? values.quietHours.start : null,
      quietHoursEnd: values.quietHours.enabled ? values.quietHours.end : null,
      timezone: values.quietHours.enabled ? timezone : null,
    };
  });
}
