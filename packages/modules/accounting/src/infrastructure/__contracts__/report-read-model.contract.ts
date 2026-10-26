import { type ContractSuite } from '@pravah/testing';
import { asId, type BranchId, type OrganizationId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import { isoDate } from '../../domain/dates';
import { type AccountId } from '../../domain/ids';
import { type BalanceQuery, type ReportReadModel } from '../../domain/ports';

export interface ReportReadModelFixture {
  readonly reports: ReportReadModel;
  readonly organizationId: OrganizationId;
  readonly ar: AccountId;
  readonly sales: AccountId;
  readonly bank: AccountId;
  readonly retained: AccountId;
  readonly branchId: BranchId;
  readonly customerId: string;
  /**
   * Posts: 2026-04-10 invoice Dr AR 1,180 / Cr Sales 1,180 (customer); 2026-05-20 receipt Dr Bank
   * 500 / Cr AR 500 (customer); 2026-05-25 branch sale Dr Bank 200 / Cr Sales 200 (both lines on
   * `branchId`); 2027-03-31 closing Dr Sales 1,380 / Cr Retained Earnings 1,380.
   */
  seed(): Promise<void>;
}

const range = (
  from: string | null,
  to: string,
  extra: Partial<BalanceQuery> = {},
): BalanceQuery => ({
  from: from === null ? null : isoDate(from),
  to: isoDate(to),
  branchId: null,
  includeClosing: false,
  ...extra,
});

export const reportReadModelContract: ContractSuite<ReportReadModelFixture> = (factory) => {
  it('computes opening balances and movement per account', async () => {
    const f = await factory();
    await f.seed();
    const balances = await f.reports.accountBalances(
      f.organizationId,
      range('2026-05-01', '2026-05-31'),
    );
    if (!balances.ok) throw new Error(balances.error.toString());
    const ar = balances.value.find((b) => b.accountId === f.ar);
    expect([
      ar?.openingDebit.amount,
      ar?.openingCredit.amount,
      ar?.debit.amount,
      ar?.credit.amount,
    ]).toEqual([118_000n, 0n, 0n, 50_000n]);
    const sales = balances.value.find((b) => b.accountId === f.sales);
    expect([sales?.openingCredit.amount, sales?.credit.amount]).toEqual([118_000n, 20_000n]);
    const all = await f.reports.accountBalances(f.organizationId, range(null, '2027-03-31'));
    const bank = all.ok ? all.value.find((b) => b.accountId === f.bank) : undefined;
    expect([bank?.openingDebit.amount, bank?.debit.amount]).toEqual([0n, 70_000n]);
  });

  it('hides fiscal-year closing entries unless asked and filters by branch', async () => {
    const f = await factory();
    await f.seed();
    const plain = await f.reports.accountBalances(
      f.organizationId,
      range('2026-04-01', '2027-03-31'),
    );
    const closing = await f.reports.accountBalances(
      f.organizationId,
      range('2026-04-01', '2027-03-31', { includeClosing: true }),
    );
    const salesPlain = plain.ok ? plain.value.find((b) => b.accountId === f.sales) : undefined;
    const salesClosed = closing.ok ? closing.value.find((b) => b.accountId === f.sales) : undefined;
    expect(salesPlain?.debit.amount).toBe(0n);
    expect(salesClosed?.debit.amount).toBe(138_000n);
    expect(plain.ok && plain.value.some((b) => b.accountId === f.retained)).toBe(false);
    const branch = await f.reports.accountBalances(
      f.organizationId,
      range('2026-04-01', '2027-03-31', { branchId: f.branchId }),
    );
    expect(
      branch.ok && branch.value.map((b) => [b.accountId, b.debit.amount, b.credit.amount]).sort(),
    ).toEqual(
      [
        [f.bank, 20_000n, 0n],
        [f.sales, 0n, 20_000n],
      ].sort(),
    );
    const otherBranch = await f.reports.accountBalances(
      f.organizationId,
      range('2026-04-01', '2027-03-31', {
        branchId: asId<'BranchId'>('00000000-0000-4000-8000-00000000beef'),
      }),
    );
    expect(otherBranch.ok && otherBranch.value).toEqual([]);
  });

  it('returns monthly movements, ledger entries and party entries for drill-down', async () => {
    const f = await factory();
    await f.seed();
    const monthly = await f.reports.monthlyMovements(
      f.organizationId,
      range('2026-04-01', '2026-06-30'),
    );
    const bankMay = monthly.ok ? monthly.value.find((m) => m.accountId === f.bank) : undefined;
    expect(bankMay).toMatchObject({ month: '2026-05' });
    expect(bankMay?.debit.amount).toBe(70_000n);
    const entries = await f.reports.ledgerEntries(f.organizationId, {
      accountId: f.ar,
      from: isoDate('2026-04-01'),
      to: isoDate('2026-06-30'),
    });
    expect(
      entries.ok && entries.value.map((e) => [e.debit.amount, e.credit.amount, e.partyId]),
    ).toEqual([
      [118_000n, 0n, f.customerId],
      [0n, 50_000n, f.customerId],
    ]);
    const several = await f.reports.ledgerEntries(f.organizationId, {
      accountIds: [f.bank, f.ar],
      from: isoDate('2026-05-01'),
      to: isoDate('2026-05-31'),
    });
    expect(
      several.ok && several.value.every((e) => e.accountId === f.bank || e.accountId === f.ar),
    ).toBe(true);
    expect(several.ok && several.value).toHaveLength(3);
    const bySource = await f.reports.ledgerEntries(f.organizationId, {
      from: isoDate('2026-04-01'),
      to: isoDate('2026-06-30'),
      sourceTypes: ['invoice'],
    });
    expect(bySource.ok && bySource.value.map((e) => e.sourceType)).toEqual(['invoice', 'invoice']);
    const party = await f.reports.partyEntries(f.organizationId, 'customer', isoDate('2026-06-30'));
    expect(party.ok && party.value.map((e) => e.partyId)).toEqual([f.customerId, f.customerId]);
    const onlyApril = await f.reports.partyEntries(
      f.organizationId,
      'customer',
      isoDate('2026-04-30'),
      f.customerId,
    );
    expect(onlyApril.ok && onlyApril.value).toHaveLength(1);
    const first = await f.reports.firstJournalDate(f.organizationId);
    expect(first).toEqual({ ok: true, value: '2026-04-10' });
    const none = await f.reports.firstJournalDate(
      asId<'OrganizationId'>('00000000-0000-4000-8000-000000000000'),
    );
    expect(none).toEqual({ ok: true, value: null });
  });
};
