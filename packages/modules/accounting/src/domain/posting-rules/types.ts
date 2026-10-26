import { type AnyDomainEvent, type EventName, type EventOf } from '@pravah/events';
import { Money, err, ok, type BranchId, type Result } from '@pravah/kernel';
import { type AccountMapping } from '../account-mapping';
import { type BankAccount } from '../bank';
import { toIsoDate, type IsoDate } from '../dates';
import { AccountingErrors } from '../errors';
import { type AccountId, type BankAccountId } from '../ids';
import { type JournalLineInput } from '../journal-line';
import { type AccountingSettings } from '../settings';

/** Everything a rule may consult besides the event: the chart mapping, org settings and bank accounts. */
export interface PostingContext {
  readonly mapping: AccountMapping;
  readonly settings: AccountingSettings;
  readonly bankAccounts: readonly BankAccount[];
}

/** A journal the handler will post: dated, narrated, idempotent on (sourceType, sourceId). */
export interface PostingDraft {
  readonly journalDate: IsoDate;
  readonly narration: string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly branchId: BranchId | null;
  readonly lines: readonly JournalLineInput[];
}

/** `null` means the event needs no entry (for example a platform-billing payment). */
export type PostingRule<N extends EventName = EventName> = (
  event: EventOf<N>,
  context: PostingContext,
) => Result<PostingDraft | null>;

export type AnyPostingRule = (
  event: AnyDomainEvent,
  context: PostingContext,
) => Result<PostingDraft | null>;

export function moneyOf(json: { readonly amount: string; readonly currency: string }): Money {
  return Money.fromJSON(json);
}

/** Journal date of an event in the organisation's calendar. */
export function dateOf(iso: string, settings: AccountingSettings): IsoDate {
  return toIsoDate(new Date(iso), settings.timeZone);
}

/**
 * Resolves a bank account id from an event to its ledger account; `null` falls back to the default
 * bank (or cash) account. An id that names no bank account of the organisation is an error: posting
 * the money to a guessed account would misstate cash, so the handler fails and the event is retried.
 */
export function bankLedgerAccount(
  context: PostingContext,
  bankAccountId: string | null,
  fallback: 'bank' | 'cash' = 'bank',
): Result<AccountId> {
  if (bankAccountId === null) return context.mapping.require(fallback);
  const bank = context.bankAccounts.find((b) => b.id === (bankAccountId as BankAccountId));
  return bank ? ok(bank.accountId) : err(AccountingErrors.BankAccountNotFound({ bankAccountId }));
}
