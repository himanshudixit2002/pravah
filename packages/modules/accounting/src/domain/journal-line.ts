import { Money, err, ok, type BranchId, type Result } from '@pravah/kernel';
import { type TaxType } from './account-mapping';
import { AccountingErrors } from './errors';
import { type AccountId } from './ids';

export const PARTY_TYPES = ['customer', 'vendor'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

export interface JournalLine {
  readonly lineNo: number;
  readonly accountId: AccountId;
  readonly debit: Money;
  readonly credit: Money;
  readonly branchId: BranchId | null;
  readonly partyType: PartyType | null;
  readonly partyId: string | null;
  readonly taxType: TaxType | null;
  readonly taxRateBasisPoints: bigint | null;
  readonly narration: string | null;
}

/** A line before numbering; exactly one of `debit`/`credit` is a positive amount. */
export interface JournalLineInput {
  readonly accountId: AccountId;
  readonly debit?: Money | null;
  readonly credit?: Money | null;
  readonly branchId?: BranchId | null;
  readonly partyType?: PartyType | null;
  readonly partyId?: string | null;
  readonly taxType?: TaxType | null;
  readonly taxRateBasisPoints?: bigint | null;
  readonly narration?: string | null;
}

export interface LineExtras {
  readonly branchId?: BranchId | null;
  readonly partyType?: PartyType | null;
  readonly partyId?: string | null;
  readonly taxType?: TaxType | null;
  readonly taxRateBasisPoints?: bigint | null;
  readonly narration?: string | null;
}

export function debit(
  accountId: AccountId,
  amount: Money,
  extras: LineExtras = {},
): JournalLineInput {
  return { accountId, debit: amount, credit: null, ...extras };
}

export function credit(
  accountId: AccountId,
  amount: Money,
  extras: LineExtras = {},
): JournalLineInput {
  return { accountId, debit: null, credit: amount, ...extras };
}

/**
 * Posting rules build lines from source totals that may be zero (no discount, no tax, no round-off).
 * Zero lines carry no information and are dropped; negative amounts flip sides so builders stay simple.
 */
export function compactLines(lines: readonly JournalLineInput[]): JournalLineInput[] {
  const out: JournalLineInput[] = [];
  for (const line of lines) {
    const d = line.debit ?? null;
    const c = line.credit ?? null;
    if (d !== null && !d.isZero()) {
      out.push(d.isNegative() ? { ...line, debit: null, credit: d.abs() } : line);
    } else if (c !== null && !c.isZero()) {
      out.push(c.isNegative() ? { ...line, credit: null, debit: c.abs() } : line);
    }
  }
  return out;
}

export function sumDebits(lines: readonly { readonly debit: Money }[], currency: string): Money {
  return lines.reduce((acc, line) => acc.add(line.debit), Money.zero(currency));
}

export function sumCredits(lines: readonly { readonly credit: Money }[], currency: string): Money {
  return lines.reduce((acc, line) => acc.add(line.credit), Money.zero(currency));
}

export function isBalanced(lines: readonly JournalLine[], currency: string): boolean {
  return sumDebits(lines, currency).equals(sumCredits(lines, currency));
}

/** Exactly one positive side; anything else (both, neither, negative) is an invalid line. */
function pickSide(
  debit: Money | null,
  credit: Money | null,
): { readonly kind: 'debit' | 'credit'; readonly amount: Money } | null {
  const hasDebit = debit !== null && !debit.isZero();
  const hasCredit = credit !== null && !credit.isZero();
  if (hasDebit === hasCredit) return null;
  if (hasDebit) return debit.isNegative() ? null : { kind: 'debit', amount: debit };
  return credit === null || credit.isNegative() ? null : { kind: 'credit', amount: credit };
}

/**
 * Validates and numbers lines: at least two, one currency, each with exactly one positive side,
 * and debits equal to credits (the invariant the database re-checks with a constraint trigger).
 */
export function validateJournalLines(
  inputs: readonly JournalLineInput[],
  currency: string,
): Result<readonly JournalLine[]> {
  if (inputs.length < 2) return err(AccountingErrors.JournalTooFewLines({ count: inputs.length }));
  const lines: JournalLine[] = [];
  for (const [index, input] of inputs.entries()) {
    const lineNo = index + 1;
    const side = pickSide(input.debit ?? null, input.credit ?? null);
    if (side === null) return err(AccountingErrors.JournalLineInvalid({ lineNo }));
    if (side.amount.currency.code !== currency.toUpperCase()) {
      return err(
        AccountingErrors.CurrencyMismatch({ lineNo, currency: side.amount.currency.code }),
      );
    }
    if (input.taxRateBasisPoints != null && input.taxRateBasisPoints < 0n) {
      return err(AccountingErrors.JournalLineInvalid({ lineNo, field: 'taxRate' }));
    }
    lines.push({
      lineNo,
      accountId: input.accountId,
      debit: side.kind === 'debit' ? side.amount : Money.zero(currency),
      credit: side.kind === 'credit' ? side.amount : Money.zero(currency),
      branchId: input.branchId ?? null,
      partyType: input.partyType ?? null,
      partyId: input.partyId ?? null,
      taxType: input.taxType ?? null,
      taxRateBasisPoints: input.taxRateBasisPoints ?? null,
      narration: input.narration ?? null,
    });
  }
  const debits = sumDebits(lines, currency);
  const credits = sumCredits(lines, currency);
  if (!debits.equals(credits)) {
    return err(
      AccountingErrors.JournalUnbalanced({
        debit: debits.amount.toString(),
        credit: credits.amount.toString(),
      }),
    );
  }
  return ok(lines);
}

/** The mirror image of a line: debit becomes credit and vice versa. */
export function mirrorLine(line: JournalLine): JournalLine {
  return { ...line, debit: line.credit, credit: line.debit };
}
