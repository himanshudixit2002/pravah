'use server';

import {
  AutoCategorizeInputSchema,
  CreateBankAccountInputSchema,
  ImportBankStatementInputSchema,
  MatchStatementLineInputSchema,
  ReconcileInputSchema,
  RecordTransferInputSchema,
  SaveReconciliationRuleInputSchema,
} from '@pravah/accounting';
import { defineAction } from '@/server/action';
import { runAccounting, scoped } from './shared';

/** A bank, UPI or petty-cash account; the opening balance posts in the same transaction. */
export const createBankAccount = defineAction(
  scoped(CreateBankAccountInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.createBankAccount.execute(input, ctx),
    ),
  { name: 'accounting.createBankAccount' },
);

/**
 * The statement wizard: `preview` parses and flags duplicates without storing anything (so it
 * does not refresh the page), `commit` stores the new lines.
 */
export const importBankStatement = defineAction(
  scoped(ImportBankStatementInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(
      orgSlug,
      context,
      (accounting, ctx) => accounting.useCases.importBankStatement.execute(input, ctx),
      { refresh: input.mode === 'commit' },
    ),
  { name: 'accounting.importBankStatement' },
);

/** Applies the reconciliation rules to unmatched lines as suggestions (nothing posts). */
export const autoCategorize = defineAction(
  scoped(AutoCategorizeInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.autoCategorize.execute(input, ctx),
    ),
  { name: 'accounting.autoCategorize' },
);

export const saveReconciliationRule = defineAction(
  scoped(SaveReconciliationRuleInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.saveReconciliationRule.execute(input, ctx),
    ),
  { name: 'accounting.saveReconciliationRule' },
);

/** Match to a journal or payment, categorise (posts a journal), exclude or unmatch one line. */
export const matchStatementLine = defineAction(
  scoped(MatchStatementLineInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.matchStatementLine.execute(input, ctx),
    ),
  { name: 'accounting.matchStatementLine' },
);

/** Finishes a reconciliation at a statement date and closing balance; the database computes it. */
export const reconcile = defineAction(
  scoped(ReconcileInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.reconcile.execute(input, ctx),
    ),
  { name: 'accounting.reconcile' },
);

/** Moves money between two bank or cash accounts (including topping up petty cash). */
export const recordTransfer = defineAction(
  scoped(RecordTransferInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.recordTransfer.execute(input, ctx),
    ),
  { name: 'accounting.recordTransfer' },
);
