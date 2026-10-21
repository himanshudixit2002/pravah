import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, UuidSchema } from '../schemas';

export const SubscriptionChanged = defineEvent(
  'SubscriptionChanged',
  1,
  z.object({
    organizationId: UuidSchema,
    subscriptionId: UuidSchema,
    fromPlanCode: z.string().nullable(),
    toPlanCode: z.string(),
    status: z.enum(['trialing', 'active', 'past_due', 'cancelled', 'expired']),
    effectiveAt: IsoDateTimeSchema,
    trialEndsAt: IsoDateTimeSchema.nullable(),
    reason: z.enum([
      'registration',
      'upgrade',
      'downgrade',
      'renewal',
      'payment_failed',
      'cancellation',
      'admin_override',
      'trial_ended',
    ]),
  }),
);

export const PlanLimitReached = defineEvent(
  'PlanLimitReached',
  1,
  z.object({
    organizationId: UuidSchema,
    limitKey: z.string(),
    limit: z.number().int(),
    used: z.number().int(),
  }),
);

export const billingEvents = { SubscriptionChanged, PlanLimitReached } as const;
