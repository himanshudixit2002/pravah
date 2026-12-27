import { type AccountingStatusDto } from '@pravah/accounting';
import { describe, expect, it } from 'vitest';
import { flagsOf, sortClients, type ClientRow } from './practice';

const status = (patch: Partial<AccountingStatusDto>): AccountingStatusDto => ({
  asOf: '2026-10-26',
  pendingApprovals: 0,
  draftJournals: 0,
  unlockedPastPeriods: 0,
  oldestUnlockedPeriodStart: null,
  bankAccounts: [],
  ...patch,
});

const row = (name: string, value: AccountingStatusDto | null): ClientRow => ({
  slug: name.toLowerCase(),
  name,
  roleKey: 'accountant',
  planCode: 'pro',
  status: value,
});

describe('practice view', () => {
  it('counts bank accounts with unmatched lines or an unbalanced last reconciliation', () => {
    expect(
      flagsOf(
        status({
          pendingApprovals: 2,
          bankAccounts: [
            { bankAccountId: 'a', name: 'HDFC', unmatchedLines: 4, lastReconciledDate: null, lastReconciliationBalanced: null },
            { bankAccountId: 'b', name: 'SBI', unmatchedLines: 0, lastReconciledDate: '2026-09-30', lastReconciliationBalanced: false },
            { bankAccountId: 'c', name: 'Cash', unmatchedLines: 0, lastReconciledDate: '2026-10-25', lastReconciliationBalanced: true },
          ],
        }),
      ),
    ).toEqual({ pendingApprovals: 2, draftJournals: 0, unlockedPastPeriods: 0, unreconciledAccounts: 2, unmatchedLines: 4 });
  });

  it('puts clients needing attention first and unreadable books last', () => {
    const sorted = sortClients([
      row('Zen Cafe', status({})),
      row('Alpha Mart', null),
      row('Chai Point', status({ unlockedPastPeriods: 2 })),
      row('Bake House', status({ draftJournals: 1 })),
    ]);
    expect(sorted.map((client) => client.name)).toEqual(['Chai Point', 'Bake House', 'Zen Cafe', 'Alpha Mart']);
  });
});
