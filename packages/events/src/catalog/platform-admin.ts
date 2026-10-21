import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const VerificationRequested = defineEvent(
  'VerificationRequested',
  1,
  z.object({ organizationId: UuidSchema, requestId: UuidSchema, requestedAt: IsoDateTimeSchema }),
);
export const VerificationDecided = defineEvent(
  'VerificationDecided',
  1,
  z.object({
    organizationId: UuidSchema,
    requestId: UuidSchema,
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().nullable(),
    decidedBy: UuidSchema,
    decidedAt: IsoDateTimeSchema,
  }),
);
export const OrganizationSuspended = defineEvent(
  'OrganizationSuspended',
  1,
  z.object({
    organizationId: UuidSchema,
    reason: z.string(),
    suspendedBy: UuidSchema,
    suspendedAt: IsoDateTimeSchema,
  }),
);
export const OrganizationReactivated = defineEvent(
  'OrganizationReactivated',
  1,
  z.object({
    organizationId: UuidSchema,
    reactivatedBy: UuidSchema,
    reactivatedAt: IsoDateTimeSchema,
  }),
);

export const platformAdminEvents = {
  VerificationRequested,
  VerificationDecided,
  OrganizationSuspended,
  OrganizationReactivated,
} as const;
