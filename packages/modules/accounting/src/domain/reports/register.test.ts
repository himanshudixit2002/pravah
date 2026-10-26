import { Money, asId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { isoDate } from '../dates';
import { type AccountId } from '../ids';
import { buildRegister } from './general-ledger';
import { type LedgerEntry } from './types';

const AR = asId<'AccountId'>('00000000-0000-4000-8000-0000000000a1') as AccountId;
const SALES = asId<'AccountId'>('00000000-0000-4000-8000-0000000000a2') as AccountId;
const GST = asId<'AccountId'>('00000000-0000-4000-8000-0000000000a3') as AccountId;

function entry(
  journal: string,
  status: LedgerEntry['journalStatus'],
  accountId: AccountId,
  debit: number,
  credit: number,
): LedgerEntry {
  return {
    journalId: asId<'JournalId'>(journal),
    journalNumber: null,
    journalDate: isoDate('2026-04-10'),
    journalStatus: status,
    narration: journal,
    sourceType: 'invoice',
    sourceId: journal,
    lineNo: 1,
    accountId,
    debit: Money.of(debit, 'INR'),
    credit: Money.of(credit, 'INR'),
    branchId: null,
    partyType: null,
    partyId: null,
    taxType: null,
    taxRateBasisPoints: null,
    lineNarration: null,
  };
}

describe('registers', () => {
  it('lists a voided invoice but leaves it out of the totals', () => {
    const entries = [
      entry('inv-1', 'posted', AR, 11_800, 0),
      entry('inv-1', 'posted', SALES, 0, 10_000),
      entry('inv-1', 'posted', GST, 0, 1_800),
      entry('inv-2', 'reversed', AR, 5_900, 0),
      entry('inv-2', 'reversed', SALES, 0, 5_000),
      entry('inv-2', 'reversed', GST, 0, 900),
    ];
    const register = buildRegister(entries, AR, new Set([GST]), 'receivable', 'INR');
    expect(
      register.rows.map((r) => [r.sourceId, r.isReversed, r.taxable.amount, r.tax.amount]),
    ).toEqual([
      ['inv-1', false, 10_000n, 1_800n],
      ['inv-2', true, 5_000n, 900n],
    ]);
    expect([register.taxable.amount, register.tax.amount, register.total.amount]).toEqual([
      10_000n,
      1_800n,
      11_800n,
    ]);
  });
});
