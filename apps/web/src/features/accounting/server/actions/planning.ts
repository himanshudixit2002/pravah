'use server';

import {
  AddFixedAssetInputSchema,
  DisposeFixedAssetInputSchema,
  RunDepreciationInputSchema,
  SetBudgetInputSchema,
} from '@pravah/accounting';
import { defineAction } from '@/server/action';
import { runAccounting, scoped } from './shared';

/** One account's monthly budget for a fiscal year (`ledger.post`, advanced plan). */
export const setBudget = defineAction(
  scoped(SetBudgetInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.setBudget.execute(input, ctx),
    ),
  { name: 'accounting.setBudget' },
);

export const addFixedAsset = defineAction(
  scoped(AddFixedAssetInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.addFixedAsset.execute(input, ctx),
    ),
  { name: 'accounting.addFixedAsset' },
);

/** Posts every month of depreciation due up to a date (each month posts once). */
export const runDepreciation = defineAction(
  scoped(RunDepreciationInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.runDepreciation.execute(input, ctx),
    ),
  { name: 'accounting.runDepreciation' },
);

export const disposeFixedAsset = defineAction(
  scoped(DisposeFixedAssetInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.disposeFixedAsset.execute(input, ctx),
    ),
  { name: 'accounting.disposeFixedAsset' },
);
