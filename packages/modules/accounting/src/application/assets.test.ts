import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });

describe('fixed assets and depreciation', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit({ now: '2026-07-31T09:00:00.000Z' });
    await kit.seedChart();
  });

  it('registers an asset, posts the purchase and runs monthly depreciation idempotently', async () => {
    const bank = await kit.createBankAccount('HDFC', 2_00_000);
    const added = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Espresso machine',
        cost: inr(1_20_000),
        salvage: inr(12_000),
        purchaseDate: '2026-04-01',
        method: 'slm',
        lifeYears: 3,
        paidFromBankAccountId: bank.id,
      },
      kit.ownerContext(),
    );
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value).toMatchObject({
      status: 'active',
      assetAccountId: kit.account('fixed_assets').id,
      depreciationAccountId: kit.account('depreciation_expense').id,
    });
    const purchase = kit.db.findBySource(
      kit.organizationId,
      'fixed_asset_purchase',
      added.value.id,
    );
    expect(purchase?.status).toBe('posted');
    const run = unwrapOrThrow(
      await kit.module.useCases.runDepreciation.execute({}, kit.ownerContext()),
    );
    // Months ending by 31 July: April, May, June, July.
    expect(run.posted.map((p) => p.periodStart)).toEqual([
      '2026-04-01',
      '2026-05-01',
      '2026-06-01',
      '2026-07-01',
    ]);
    expect(run.posted[0]?.journal).toMatchObject({
      sourceType: 'depreciation',
      journalDate: '2026-04-30',
    });
    expect(
      run.posted[0]?.journal.lines.map((l) => [l.accountId, l.debit.amount, l.credit.amount]),
    ).toEqual([
      [kit.account('depreciation_expense').id, '300000', '0'],
      [kit.account('accumulated_depreciation').id, '0', '300000'],
    ]);
    const again = unwrapOrThrow(
      await kit.module.useCases.runDepreciation.execute({}, kit.ownerContext()),
    );
    expect(again.posted).toHaveLength(0);
    const later = unwrapOrThrow(
      await kit.module.useCases.runDepreciation.execute(
        { asOf: '2026-09-30', assetId: added.value.id },
        kit.ownerContext(),
      ),
    );
    expect(later.posted.map((p) => p.periodStart)).toEqual(['2026-08-01', '2026-09-01']);
    const schedule = unwrapOrThrow(
      await kit.module.queries.getDepreciationSchedule.execute(
        { assetId: added.value.id },
        kit.ownerContext(),
      ),
    );
    expect(schedule.schedule).toHaveLength(36);
    expect(schedule.schedule.filter((e) => e.journalId !== null)).toHaveLength(6);
    expect(schedule.schedule.at(-1)?.closingBookValue).toEqual(inr(12_000));
    const list = unwrapOrThrow(
      await kit.module.queries.listFixedAssets.execute({}, kit.ownerContext()),
    );
    expect(list).toHaveLength(1);
    const bs = unwrapOrThrow(
      await kit.module.queries.getBalanceSheet.execute({ asOf: '2026-09-30' }, kit.ownerContext()),
    );
    expect(bs.isBalanced).toBe(true);
    const fixed = bs.assets.find((s) => s.groupKey === 'fixed_assets');
    expect(fixed?.total).toEqual(inr(1_02_000));
    const missing = await kit.module.queries.getDepreciationSchedule.execute(
      { assetId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_FIXED_ASSET_NOT_FOUND');
  });

  it('skips locked periods and validates terms and accounts', async () => {
    const added = unwrapOrThrow(
      await kit.module.useCases.addFixedAsset.execute(
        {
          name: 'Fridge',
          cost: inr(60_000),
          purchaseDate: '2026-04-01',
          method: 'wdv',
          lifeYears: 5,
          rateBasisPoints: '4000',
        },
        kit.ownerContext(),
      ),
    );
    expect(added.rateBasisPoints).toBe('4000');
    expect(kit.db.journals.size).toBe(0);
    const april = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2026-04-30' }, kit.ownerContext()),
    );
    unwrapOrThrow(
      await kit.module.useCases.lockPeriod.execute(
        { periodId: april.period.id },
        kit.ownerContext(),
      ),
    );
    const run = unwrapOrThrow(
      await kit.module.useCases.runDepreciation.execute({ asOf: '2026-05-31' }, kit.ownerContext()),
    );
    expect(run.skipped).toBe(1);
    expect(run.posted.map((p) => p.periodStart)).toEqual(['2026-05-01']);
    const bad = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Bad',
        cost: inr(100),
        salvage: inr(200),
        purchaseDate: '2026-04-01',
        method: 'slm',
        lifeYears: 3,
      },
      kit.ownerContext(),
    );
    expect(!bad.ok && bad.error.code).toBe('ACCT_FIXED_ASSET_INVALID');
    const wrongType = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Bad',
        cost: inr(100),
        purchaseDate: '2026-04-01',
        method: 'slm',
        lifeYears: 3,
        assetAccountId: kit.account('sales').id,
      },
      kit.ownerContext(),
    );
    expect(!wrongType.ok && wrongType.error.code).toBe('ACCT_FIXED_ASSET_INVALID');
    const unknownAccount = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Bad',
        cost: inr(100),
        purchaseDate: '2026-04-01',
        method: 'slm',
        lifeYears: 3,
        assetAccountId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!unknownAccount.ok && unknownAccount.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const noBank = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Bad',
        cost: inr(100),
        purchaseDate: '2026-04-01',
        method: 'slm',
        lifeYears: 3,
        paidFromBankAccountId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!noBank.ok && noBank.error.code).toBe('ACCT_BANK_ACCOUNT_NOT_FOUND');
    const forbidden = await kit.module.useCases.runDepreciation.execute(
      {},
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const explicit = await kit.module.useCases.addFixedAsset.execute(
      {
        name: 'Laptop',
        cost: inr(50_000),
        purchaseDate: '2026-05-01',
        method: 'slm',
        lifeYears: 3,
        assetAccountId: kit.account('fixed_assets').id,
        depreciationAccountId: kit.account('depreciation_expense').id,
        accumulatedAccountId: kit.account('accumulated_depreciation').id,
      },
      kit.ownerContext(),
    );
    expect(explicit.ok).toBe(true);
  });
});
