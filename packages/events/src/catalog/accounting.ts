import { z } from 'zod';
import { defineEvent } from '../envelope';
import { IsoDateTimeSchema, MoneySchema, UuidSchema } from '../schemas';

export const JournalPosted = defineEvent(
  'JournalPosted',
  1,
  z.object({
    organizationId: UuidSchema,
    journalId: UuidSchema,
    sourceType: z.string(),
    sourceId: z.string().nullable(),
    postedAt: IsoDateTimeSchema,
    totalDebit: MoneySchema,
  }),
);

export const PeriodLocked = defineEvent(
  'PeriodLocked',
  1,
  z.object({ organizationId: UuidSchema, periodId: UuidSchema, lockedAt: IsoDateTimeSchema }),
);

/**
 * A locked period was reopened for adjustments. Sensitive like `PeriodLocked` (audit trail) and the
 * accountant workspace flags organisations with unlocked past periods.
 */
export const PeriodUnlocked = defineEvent(
  'PeriodUnlocked',
  1,
  z.object({ organizationId: UuidSchema, periodId: UuidSchema, unlockedAt: IsoDateTimeSchema }),
);

export const accountingEvents = { JournalPosted, PeriodLocked, PeriodUnlocked } as const;
