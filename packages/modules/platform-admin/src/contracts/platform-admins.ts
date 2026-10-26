import { z } from 'zod';
import { IsoDateTimeSchema, ReasonSchema, UuidSchema } from './common';

export const GrantPlatformAdminInputSchema = z.object({ userId: UuidSchema, reason: ReasonSchema });
export type GrantPlatformAdminInput = z.input<typeof GrantPlatformAdminInputSchema>;

export const RevokePlatformAdminInputSchema = z.object({
  userId: UuidSchema,
  reason: ReasonSchema,
});
export type RevokePlatformAdminInput = z.input<typeof RevokePlatformAdminInputSchema>;

export const PlatformAdminDtoSchema = z.object({
  userId: UuidSchema,
  grantedBy: UuidSchema.nullable(),
  grantedAt: IsoDateTimeSchema,
  displayName: z.string().nullable(),
  email: z.string().nullable(),
});
export type PlatformAdminDto = z.infer<typeof PlatformAdminDtoSchema>;
