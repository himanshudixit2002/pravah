import { z } from 'zod';
import { IsoDateTimeSchema, PlatformSchema, UuidSchema } from './common';

const SupabaseSessionIdSchema = z.string().min(1).max(128);

export const RecordLoginInputSchema = z.object({
  supabaseSessionId: SupabaseSessionIdSchema,
  deviceLabel: z.string().max(120).nullable().default(null),
  platform: PlatformSchema,
  userAgent: z.string().max(512).nullable().default(null),
  /** IPv4 or IPv6 text; the database column is `inet` and rejects garbage. */
  ipAddress: z.string().max(45).nullable().default(null),
});
export type RecordLoginInput = z.input<typeof RecordLoginInputSchema>;

export const SessionDtoSchema = z.object({
  id: UuidSchema,
  deviceLabel: z.string().nullable(),
  platform: PlatformSchema,
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  status: z.enum(['active', 'revoked']),
  isCurrent: z.boolean(),
  lastSeenAt: IsoDateTimeSchema,
  createdAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
});
export type SessionDto = z.infer<typeof SessionDtoSchema>;

export const RecordLoginOutputSchema = z.object({
  session: SessionDtoSchema,
  isNewDevice: z.boolean(),
});
export type RecordLoginOutput = z.infer<typeof RecordLoginOutputSchema>;

export const ListSessionsInputSchema = z.object({
  includeRevoked: z.boolean().default(false),
  /** Marks `isCurrent` on the matching row. */
  currentSupabaseSessionId: SupabaseSessionIdSchema.nullable().default(null),
});
export type ListSessionsInput = z.input<typeof ListSessionsInputSchema>;

export const RevokeSessionInputSchema = z.object({ sessionId: UuidSchema });
export type RevokeSessionInput = z.infer<typeof RevokeSessionInputSchema>;

export const RevokeOtherSessionsInputSchema = z.object({
  currentSupabaseSessionId: SupabaseSessionIdSchema.nullable().default(null),
});
export type RevokeOtherSessionsInput = z.input<typeof RevokeOtherSessionsInputSchema>;

export const RevokeOtherSessionsOutputSchema = z.object({ revokedCount: z.number().int() });
export type RevokeOtherSessionsOutput = z.infer<typeof RevokeOtherSessionsOutputSchema>;
