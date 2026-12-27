import {
  type GeneralLedgerDto,
  type LedgerEntryDto,
  type StatementLineDto,
} from '@pravah/accounting';
import { type AccountOption } from '../model/account-options';

/** Test data builders for the finance features' unit and component tests. */
export const inr = (amount: string) => ({ amount, currency: 'INR' });

export function statementLine(
  overrides: Partial<StatementLineDto> & { readonly id: string },
): StatementLineDto {
  return {
    importId: '00000000-0000-4000-8000-000000000900',
    bankAccountId: '00000000-0000-4000-8000-000000000901',
    txnDate: '2026-10-05',
    narration: 'NEFT',
    debit: inr('0'),
    credit: inr('0'),
    balance: null,
    status: 'unmatched',
    matchedJournalId: null,
    matchedPaymentId: null,
    categoryAccountId: null,
    partyType: null,
    partyId: null,
    fingerprint: overrides.id,
    ...overrides,
  };
}

export function ledgerEntry(
  overrides: Partial<LedgerEntryDto> & { readonly journalId: string },
): LedgerEntryDto {
  return {
    journalNumber: null,
    journalDate: '2026-10-05',
    journalStatus: 'posted',
    narration: 'Journal',
    sourceType: 'invoice_payment',
    sourceId: null,
    lineNo: 1,
    accountId: '00000000-0000-4000-8000-000000000902',
    debit: inr('0'),
    credit: inr('0'),
    branchId: null,
    partyType: null,
    partyId: null,
    taxType: null,
    taxRateBasisPoints: null,
    lineNarration: null,
    ...overrides,
  };
}

/** A general ledger whose running balance follows the entries in order. */
export function generalLedger(entries: readonly LedgerEntryDto[], opening = '0'): GeneralLedgerDto {
  let balance = BigInt(opening);
  const lines = entries.map((entry) => {
    balance += BigInt(entry.debit.amount) - BigInt(entry.credit.amount);
    return { entry, runningBalance: inr(balance.toString()) };
  });
  const total = (side: 'debit' | 'credit') =>
    entries.reduce((sum, entry) => sum + BigInt(entry[side].amount), 0n).toString();
  return {
    accountId: '00000000-0000-4000-8000-000000000902',
    from: '2026-10-01',
    to: '2026-10-31',
    openingBalance: inr(opening),
    lines,
    totalDebit: inr(total('debit')),
    totalCredit: inr(total('credit')),
    closingBalance: inr(balance.toString()),
  };
}

export function accountOption(
  overrides: Partial<AccountOption> & Pick<AccountOption, 'id' | 'code' | 'name' | 'type'>,
): AccountOption {
  return {
    groupKey: 'operating_expenses',
    isBank: false,
    isCash: false,
    isActive: true,
    isSystem: false,
    systemKey: null,
    parentId: null,
    version: 1,
    ...overrides,
  };
}
