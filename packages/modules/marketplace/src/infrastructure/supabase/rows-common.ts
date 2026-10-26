import { z } from 'zod';
import { type WeeklyHours } from '../../domain/opening-hours';
import { type SocialLinks } from '../../domain/storefront-settings';
import { SOCIAL_PLATFORMS, WEEKDAYS, type SocialPlatform } from '../../domain/types';

/*
 * Building blocks of the row schemas. PostgREST returns snake_case columns; JSON documents inside
 * jsonb columns use the TypeScript contracts' camelCase keys. Timestamps arrive as ISO strings with
 * microseconds, numerics as JSON numbers, bigint minor units as numbers (or strings inside jsonb).
 */

export const TimestampSchema = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'an ISO timestamp')
  .transform((s) => new Date(s));

export const NumericSchema = z
  .union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/)])
  .transform(Number);

/** Minor units as an integer string, whichever JSON type carried them. */
export const MinorSchema = z
  .union([z.number().int(), z.string().regex(/^-?\d+$/)])
  .transform((v) => String(v));

export const TimeRangeRowSchema = z.object({ open: z.string(), close: z.string() });

/** Unknown keys are tolerated and dropped (branch hours come from another module). */
export const WeeklyHoursRowSchema = z
  .record(z.string(), z.array(TimeRangeRowSchema))
  .transform((record): WeeklyHours => {
    const out: Partial<Record<(typeof WEEKDAYS)[number], { open: string; close: string }[]>> = {};
    for (const day of WEEKDAYS) {
      const ranges = record[day];
      if (ranges !== undefined && ranges.length > 0) out[day] = ranges;
    }
    return out;
  });

/** Known platforms only. */
export const SocialRowSchema = z.record(z.string(), z.string()).transform((record): SocialLinks => {
  const out: Partial<Record<SocialPlatform, string>> = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const url = record[platform];
    if (url !== undefined) out[platform] = url;
  }
  return out;
});

export const ContactRowSchema = z.object({
  phone: z.string().nullable().default(null),
  whatsapp: z.string().nullable().default(null),
  email: z.string().nullable().default(null),
  website: z.string().nullable().default(null),
  showCall: z.boolean().default(true),
  showWhatsapp: z.boolean().default(true),
  showDirections: z.boolean().default(true),
});

export const HistogramRowSchema = z.object({
  '1': z.number().int().nonnegative().default(0),
  '2': z.number().int().nonnegative().default(0),
  '3': z.number().int().nonnegative().default(0),
  '4': z.number().int().nonnegative().default(0),
  '5': z.number().int().nonnegative().default(0),
});

/** `{n, t, id}` keyset cursors travel as JSON to the SQL functions. */
export function cursorArg(
  cursor: { n: number | null; t: string | null; id: string } | null,
): Record<string, unknown> | null {
  return cursor === null ? null : { n: cursor.n, t: cursor.t, id: cursor.id };
}
