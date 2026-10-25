import { type ContractSuite } from '@pravah/testing';
import { type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { type IsoDate } from '../../domain/dates';
import { type AccountId } from '../../domain/ids';
import { type ReportReadModel } from '../../domain/ports';

export interface ReportReadModelFixture {
  readonly reports: ReportReadModel;
  readonly organizationId: OrganizationId;
  readonly ar: AccountId;
  readonly sales: AccountId;
  readonly bank: AccountId;
  readonly customerId: string;
  /** Posts: 2026-04-10 Dr AR 1,180 / Cr Sales 1,180 (customer), 2026-05-20 Dr Bank 500 / Cr AR 500. */
  seed(): Promise<void>;
}

export const reportReadModelContract: ContractSuite<ReportReadModelFixture> = (factory) => {
  it('computes opening and movement per account, monthly movements, ledger and party entries', async () => {
    const f = await factory();
    await f.seed();
    const balances = await f.reports.accountBalances(f.organizationId, {
      from: '2026-05-01' as IsoDate,
      to: '2026-05-31' as IsoDate,
      branchId: null,
      includeClosing: false,
    });
    expect(balances.ok).toBe(true);
    if (!balances.ok) return;
    const ar = balances.value.find((b) => b.accountId === f.ar);
    expect(ar?.openingDebit.amount).toBe(118_000n);
    expect(ar?.credit.amount).toBe(50_000n);
    const sales = balances.value.find((b) => b.accountId === f.sales);
    expect(sales?.openingCredit.amount).toBe(118_000n);
    expect(sales?.credit.amount).toBe(0n);
    const monthly = await f.reports.monthlyMovements(f.organizationId, {
      from: '2026-04-01' as IsoDate,
      to: '2026-06-30' as IsoDate,
      branchId: null,
      includeClosing: false,
    });
    expect(monthly.ok && monthly.value.find((m) => m.accountId === f.bank)).toMatchObject({
      month: '2026-05',
    });
    const entries = await f.reports.ledgerEntries(f.organizationId, {
      accountId: f.ar,
      from: '2026-04-01' as IsoDate,
      to: '2026-06-30' as IsoDate,
    });
    expect(entries.ok && entries.value.map((e) => [e.debit.amount, e.credit.amount])).toEqual([
      [118_000n, 0n],
      [0n, 50_000n],
    ]);
    const bySource = await f.reports.ledgerEntries(f.organizationId, {
      from: '2026-04-01' as IsoDate,
      to: '2026-06-30' as IsoDate,
      sourceTypes: ['invoice'],
    });
    expect(bySource.ok && bySource.value.every((e) => e.sourceType === 'invoice')).toBe(true);
    const party = await f.reports.partyEntries(
      f.organizationId,
      'customer',
      '2026-06-30' as IsoDate,
    );
    expect(party.ok && party.value.map((e) => e.partyId)).toEqual([f.customerId, f.customerId]);
    const onlyOne = await f.reports.partyEntries(
      f.organizationId,
      'customer',
      '2026-04-30' as IsoDate,
      f.customerId,
    );
    expect(onlyOne.ok && onlyOne.value).toHaveLength(1);
    const first = await f.reports.firstJournalDate(f.organizationId);
    expect(first).toEqual({ ok: true, value: '2026-04-10' });
    const none = await f.reports.firstJournalDate(
      '00000000-0000-4000-8000-000000000000' as OrganizationId,
    );
    expect(none).toEqual({ ok: true, value: null });
  });
};
