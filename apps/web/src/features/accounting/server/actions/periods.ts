'use server';

import {
  CloseFiscalYearInputSchema,
  ImportOpeningBalancesInputSchema,
  LockPeriodInputSchema,
} from '@pravah/accounting';
import { defineAction } from '@/server/action';
import { runAccounting, scoped } from './shared';

/** Locks a month: nothing posts into it until it is unlocked (`period.lock`, full plan). */
export const lockPeriod = defineAction(
  scoped(LockPeriodInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.lockPeriod.execute(input, ctx),
    ),
  { name: 'accounting.lockPeriod' },
);

export const unlockPeriod = defineAction(
  scoped(LockPeriodInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.unlockPeriod.execute(input, ctx),
    ),
  { name: 'accounting.unlockPeriod' },
);

/** Closes income and expenses into retained earnings, locks the year and opens the next one. */
export const closeFiscalYear = defineAction(
  scoped(CloseFiscalYearInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.closeFiscalYear.execute(input, ctx),
    ),
  { name: 'accounting.closeFiscalYear' },
);

/** Opening balances as of a date, balanced against Opening Balance Equity. */
export const importOpeningBalances = defineAction(
  scoped(ImportOpeningBalancesInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.importOpeningBalances.execute(input, ctx),
    ),
  { name: 'accounting.importOpeningBalances' },
);
