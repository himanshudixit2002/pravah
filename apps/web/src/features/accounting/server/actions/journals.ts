'use server';

import {
  ApproveJournalInputSchema,
  CreateRecurringJournalInputSchema,
  ExportToTallyInputSchema,
  PostManualJournalInputSchema,
  RejectJournalInputSchema,
  ReverseJournalInputSchema,
} from '@pravah/accounting';
import { defineAction } from '@/server/action';
import { runAccounting, scoped } from './shared';

/** Posts a manual journal, submits it for approval, or saves a draft (`ledger.post`, full plan). */
export const postManualJournal = defineAction(
  scoped(PostManualJournalInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.postManualJournal.execute(input, ctx),
    ),
  { name: 'accounting.postManualJournal' },
);

/** Maker-checker: posts a draft or a journal waiting for approval. */
export const approveJournal = defineAction(
  scoped(ApproveJournalInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.approveJournal.execute(input, ctx),
    ),
  { name: 'accounting.approveJournal' },
);

/** Sends a journal waiting for approval back to its author as a draft. */
export const rejectJournal = defineAction(
  scoped(RejectJournalInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.rejectJournal.execute(input, ctx),
    ),
  { name: 'accounting.rejectJournal' },
);

/** Posts the mirror journal of a posted one (the only correction a posted journal allows). */
export const reverseJournal = defineAction(
  scoped(ReverseJournalInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.reverseJournal.execute(input, ctx),
    ),
  { name: 'accounting.reverseJournal' },
);

export const createRecurringJournal = defineAction(
  scoped(CreateRecurringJournalInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(orgSlug, context, (accounting, ctx) =>
      accounting.useCases.createRecurringJournal.execute(input, ctx),
    ),
  { name: 'accounting.createRecurringJournal' },
);

/** The posted journals of a range as Tally XML (`ledger.view`, full plan); nothing is stored. */
export const exportToTally = defineAction(
  scoped(ExportToTallyInputSchema),
  ({ orgSlug, input }, context) =>
    runAccounting(
      orgSlug,
      context,
      (accounting, ctx) => accounting.useCases.exportToTally.execute(input, ctx),
      { refresh: false },
    ),
  { name: 'accounting.exportToTally' },
);
