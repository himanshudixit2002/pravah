'use server';

import {
  CreateAccountInputSchema,
  InitializeChartInputSchema,
  UpdateAccountInputSchema,
} from '@pravah/accounting';
import { defineAction } from '@/server/action';
import { runAccounting, scoped } from './shared';

/** Seeds the chart from a business-type template; existing codes and roles are kept. */
export const initializeChart = defineAction(
  scoped(InitializeChartInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.initializeChart.execute(input, ctx),
    ),
  { name: 'accounting.initializeChart' },
);

export const createAccount = defineAction(
  scoped(CreateAccountInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.createAccount.execute(input, ctx),
    ),
  { name: 'accounting.createAccount' },
);

/** Renames, regroups, re-parents or (de)activates an account, optimistic on its version. */
export const updateAccount = defineAction(
  scoped(UpdateAccountInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.updateAccount.execute(input, ctx),
    ),
  { name: 'accounting.updateAccount' },
);
