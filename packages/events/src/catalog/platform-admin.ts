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

/**
 * A platform admin triaged a risk signal that rewards, engagement or a sign-in flow raised.
 * `blocked` means blocklist entries were added for the actor; the producing module may react
 * (for example reject the claim still waiting for review). `organizationId` is null for
 * platform-level signals such as suspicious logins.
 */
export const RiskSignalResolved = defineEvent(
  'RiskSignalResolved',
  1,
  z.object({
    signalId: UuidSchema,
    organizationId: UuidSchema.nullable(),
    kind: z.enum(['claim', 'redemption', 'referral', 'login']),
    subjectType: z.string().min(1),
    subjectId: z.string().min(1),
    customerId: UuidSchema.nullable(),
    resolution: z.enum(['resolved', 'blocked']),
    resolvedBy: UuidSchema,
    resolvedAt: IsoDateTimeSchema,
  }),
);

export const platformAdminEvents = {
  VerificationRequested,
  VerificationDecided,
  OrganizationSuspended,
  OrganizationReactivated,
  RiskSignalResolved,
} as const;
