import {
  IsoDateSchema,
  PostManualJournalInputSchema,
  UuidSchema,
  type JournalLineInputDto,
  type PostManualJournalInput,
} from '@pravah/accounting';
import { z } from 'zod';
import { isPositiveMinor, subtractMinor, sumMinor, toBigInt } from '../shared/money';

/**
 * The manual journal form: one row per line with a debit or a credit in minor units (what
 * `MoneyInput` reports), checked live for balance. Rules come from the accounting contract
 * (`PostManualJournalInputSchema`): narration length, 2-200 lines, calendar dates; the form adds
 * the per-line "exactly one side" rule and the balance rule with message keys from
 * `dashboard.accounting.journals.validation`.
 */
export const JOURNAL_FORM_MESSAGES = {
  accountRequired: 'ACCOUNT_REQUIRED',
  oneSide: 'ONE_SIDE',
  amountRequired: 'AMOUNT_REQUIRED',
  tooFewLines: 'TOO_FEW_LINES',
  unbalanced: 'UNBALANCED',
} as const;

const MinorDraftSchema = z.string().regex(/^\d+$/).nullable();

export const JournalLineFormSchema = z.object({
  accountId: z.string(),
  debit: MinorDraftSchema,
  credit: MinorDraftSchema,
  narration: z.string().max(500),
});
export type JournalLineFormValues = z.input<typeof JournalLineFormSchema>;

/** A journal has at least two lines (the `Journal` invariant and the contract's `.min(2)`). */
export const MIN_JOURNAL_LINES = 2;

export interface JournalTotals {
  readonly debit: string;
  readonly credit: string;
  /** Debit minus credit; zero when balanced. */
  readonly difference: string;
  readonly balanced: boolean;
  /** Lines that carry an amount (blank rows are ignored until filled). */
  readonly filledLines: number;
}

/** Totals of the lines as typed; blank rows count for nothing. */
export function journalTotals(
  lines: readonly Pick<JournalLineFormValues, 'debit' | 'credit'>[],
): JournalTotals {
  const debit = sumMinor(lines.map((line) => line.debit));
  const credit = sumMinor(lines.map((line) => line.credit));
  const difference = subtractMinor(debit, credit);
  const filledLines = lines.filter(
    (line) => isPositiveMinor(line.debit) || isPositiveMinor(line.credit),
  ).length;
  return {
    debit,
    credit,
    difference,
    balanced: toBigInt(difference) === 0n && toBigInt(debit) > 0n,
    filledLines,
  };
}

/** A line nobody started: no account and no amount (dropped on submit). */
export function isBlankLine(line: JournalLineFormValues): boolean {
  return (
    line.accountId === '' &&
    !isPositiveMinor(line.debit) &&
    !isPositiveMinor(line.credit) &&
    line.narration.trim() === ''
  );
}

export const JournalFormSchema = z
  .object({
    journalDate: IsoDateSchema,
    narration: PostManualJournalInputSchema.shape.narration,
    branchId: z.string(),
    lines: z.array(JournalLineFormSchema),
    attachmentFileIds: z.array(UuidSchema).max(10),
  })
  .superRefine((values, ctx) => {
    const used = values.lines.filter((line) => !isBlankLine(line));
    used.forEach((line) => {
      const index = values.lines.indexOf(line);
      if (!UuidSchema.safeParse(line.accountId).success) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'accountId'],
          message: JOURNAL_FORM_MESSAGES.accountRequired,
        });
      }
      const hasDebit = isPositiveMinor(line.debit);
      const hasCredit = isPositiveMinor(line.credit);
      if (hasDebit && hasCredit) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'credit'],
          message: JOURNAL_FORM_MESSAGES.oneSide,
        });
      } else if (!hasDebit && !hasCredit) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', index, 'debit'],
          message: JOURNAL_FORM_MESSAGES.amountRequired,
        });
      }
    });
    if (used.length < MIN_JOURNAL_LINES) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: JOURNAL_FORM_MESSAGES.tooFewLines });
      return;
    }
    if (!journalTotals(used).balanced) {
      ctx.addIssue({ code: 'custom', path: ['lines'], message: JOURNAL_FORM_MESSAGES.unbalanced });
    }
  });
export type JournalFormValues = z.input<typeof JournalFormSchema>;

export function emptyJournalLine(): JournalLineFormValues {
  return { accountId: '', debit: null, credit: null, narration: '' };
}

/** The contract lines of the filled rows, amounts as `MoneyDto` in the ledger currency. */
export function toJournalLineInputs(
  lines: readonly JournalLineFormValues[],
  currency: string,
): JournalLineInputDto[] {
  return lines
    .filter((line) => !isBlankLine(line))
    .map((line) => ({
      accountId: line.accountId,
      debit: isPositiveMinor(line.debit)
        ? { amount: toBigInt(line.debit).toString(), currency }
        : null,
      credit: isPositiveMinor(line.credit)
        ? { amount: toBigInt(line.credit).toString(), currency }
        : null,
      narration: line.narration.trim() === '' ? null : line.narration.trim(),
    }));
}

/** The `PostManualJournal` input for the form's values (the server validates it again). */
export function toPostManualJournalInput(
  values: JournalFormValues,
  options: {
    readonly currency: string;
    readonly saveAsDraft: boolean;
    readonly idempotencyKey: string;
  },
): PostManualJournalInput {
  return {
    journalDate: values.journalDate,
    narration: values.narration.trim(),
    lines: toJournalLineInputs(values.lines, options.currency),
    branchId: values.branchId === '' ? null : values.branchId,
    attachmentFileIds: values.attachmentFileIds,
    saveAsDraft: options.saveAsDraft,
    idempotencyKey: options.idempotencyKey,
  };
}

/**
 * Fills the other side of the last line so the journal balances: the most common keystroke saver
 * in journal entry ("balance the remainder"). Returns null when already balanced or nothing to do.
 */
export function balancingAmount(
  lines: readonly Pick<JournalLineFormValues, 'debit' | 'credit'>[],
): { readonly side: 'debit' | 'credit'; readonly amount: string } | null {
  const totals = journalTotals(lines);
  const difference = toBigInt(totals.difference);
  if (difference === 0n) return null;
  return difference > 0n
    ? { side: 'credit', amount: difference.toString() }
    : { side: 'debit', amount: (-difference).toString() };
}
