import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import { credit, debit } from '../domain/journal-line';
import {
  TEST_ACCOUNTANT,
  createAccountingTestKit,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const CUSTOMER = '00000000-0000-4000-8000-00000000c001';
const INVOICE = '00000000-0000-4000-8000-00000000f001';
const VIEWER = ['ledger.view'];

describe('tax summary, registers and the accountant workspace', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit({ now: '2026-07-31T09:00:00.000Z' });
    await kit.seedChart();
    const a = (k: string) => kit.account(k).id;
    await kit.post({
      date: '2026-04-10',
      narration: 'Invoice INV-1',
      sourceType: 'invoice',
      sourceId: INVOICE,
      lines: [
        debit(a('ar'), kit.inr(11_800), { partyType: 'customer', partyId: CUSTOMER }),
        credit(a('sales'), kit.inr(10_000)),
        credit(a('gst_output_cgst'), kit.inr(900), { taxType: 'CGST', taxRateBasisPoints: 900n }),
        credit(a('gst_output_sgst'), kit.inr(900), { taxType: 'SGST', taxRateBasisPoints: 900n }),
      ],
    });
    await kit.post({
      date: '2026-04-12',
      narration: 'Bill B-1',
      sourceType: 'vendor_bill',
      sourceId: '00000000-0000-4000-8000-00000000e001',
      lines: [
        debit(a('grni'), kit.inr(3_000)),
        debit(a('gst_input'), kit.inr(270), { taxType: 'CGST', taxRateBasisPoints: 900n }),
        debit(a('gst_input'), kit.inr(270), { taxType: 'SGST', taxRateBasisPoints: 900n }),
        credit(a('ap'), kit.inr(3_540), {
          partyType: 'vendor',
          partyId: '00000000-0000-4000-8000-00000000d001',
        }),
      ],
    });
  });

  it('summarises output tax and input credit by type and rate, and the net payable', async () => {
    const summary = unwrapOrThrow(
      await kit.module.queries.getTaxSummary.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.memberContext(TEST_ACCOUNTANT, VIEWER),
      ),
    );
    expect(
      summary.rows.map((r) => [r.direction, r.taxType, r.rateBasisPoints, r.amount.amount]),
    ).toEqual([
      ['output', 'CGST', '900', '90000'],
      ['output', 'SGST', '900', '90000'],
      ['input', 'CGST', '900', '27000'],
      ['input', 'SGST', '900', '27000'],
    ]);
    expect([summary.output.amount, summary.input.amount, summary.netPayable.amount]).toEqual([
      '180000',
      '54000',
      '126000',
    ]);
    kit.updateSettings({});
    const anon = await kit.module.queries.getTaxSummary.execute(
      { from: '2026-04-01', to: '2026-04-30' },
      kit.anonymousContext(),
    );
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
  });

  it('keeps a voided invoice in the sales register for the audit trail but out of its totals', async () => {
    const invoice = kit.db.findBySource(kit.organizationId, 'invoice', INVOICE);
    if (!invoice) throw new Error('invoice');
    unwrapOrThrow(
      await kit.module.useCases.reverseJournal.execute(
        { journalId: invoice.id, journalDate: '2026-04-20', reason: 'voided' },
        kit.ownerContext(),
      ),
    );
    const register = unwrapOrThrow(
      await kit.module.queries.getSalesRegister.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect(register.rows.map((r) => [r.sourceId, r.isReversed, r.total.amount])).toEqual([
      [INVOICE, true, '1180000'],
    ]);
    expect(register.total.amount).toBe('0');
    const purchases = unwrapOrThrow(
      await kit.module.queries.getPurchaseRegister.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect([purchases.taxable.amount, purchases.tax.amount, purchases.total.amount]).toEqual([
      '300000',
      '54000',
      '354000',
    ]);
  });

  it('flags pending approvals, open past periods and unreconciled bank accounts', async () => {
    kit.updateSettings({ requireJournalApproval: true });
    unwrapOrThrow(
      await kit.module.useCases.postManualJournal.execute(
        {
          journalDate: '2026-07-01',
          narration: 'Pending',
          lines: [
            { accountId: kit.account('expense_rent').id, debit: inr(10) },
            { accountId: kit.account('cash').id, credit: inr(10) },
          ],
        },
        kit.ownerContext(),
      ),
    );
    const bank = await kit.createBankAccount('HDFC Current', 0);
    unwrapOrThrow(
      await kit.module.useCases.importBankStatement.execute(
        {
          bankAccountId: bank.id,
          content: 'Txn Date,Remarks,Out,In\n2026-07-02,Charges,15.00,',
          columns: { date: 'Txn Date', narration: 'Remarks', debit: 'Out', credit: 'In' },
          mode: 'commit',
        },
        kit.ownerContext(),
      ),
    );
    const status = unwrapOrThrow(
      await kit.module.queries.getAccountingStatus.execute(
        { asOf: '2026-07-31' },
        kit.memberContext(TEST_ACCOUNTANT, VIEWER),
      ),
    );
    expect(status).toMatchObject({
      asOf: '2026-07-31',
      pendingApprovals: 1,
      draftJournals: 0,
      unlockedPastPeriods: 3,
      oldestUnlockedPeriodStart: '2026-04-01',
    });
    expect(status.bankAccounts).toEqual([
      {
        bankAccountId: bank.id,
        name: 'HDFC Current',
        unmatchedLines: 1,
        lastReconciledDate: null,
        lastReconciliationBalanced: null,
      },
    ]);
    const forbidden = await kit.module.queries.getAccountingStatus.execute(
      {},
      kit.memberContext(TEST_ACCOUNTANT, ['bank.reconcile']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
  });
});

describe('fixed asset disposal', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit({ now: '2026-09-30T09:00:00.000Z' });
    await kit.seedChart();
  });

  it('derecognises the asset at book value and books the profit or loss on sale', async () => {
    const bank = await kit.createBankAccount('HDFC', 1_00_000);
    const asset = unwrapOrThrow(
      await kit.module.useCases.addFixedAsset.execute(
        {
          name: 'Oven',
          cost: inr(12_000),
          purchaseDate: '2026-04-01',
          method: 'slm',
          lifeYears: 1,
          paidFromBankAccountId: bank.id,
        },
        kit.ownerContext(),
      ),
    );
    unwrapOrThrow(
      await kit.module.useCases.runDepreciation.execute({ asOf: '2026-05-31' }, kit.ownerContext()),
    );
    const noAccount = await kit.module.useCases.disposeFixedAsset.execute(
      { assetId: asset.id, disposedAt: '2026-06-15', proceeds: inr(11_000) },
      kit.ownerContext(),
    );
    expect(!noAccount.ok && noAccount.error.code).toBe('ACCT_FIXED_ASSET_INVALID');
    const stale = await kit.module.useCases.disposeFixedAsset.execute(
      { assetId: asset.id, expectedVersion: 7, disposedAt: '2026-06-15', proceeds: null },
      kit.ownerContext(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const sold = unwrapOrThrow(
      await kit.module.useCases.disposeFixedAsset.execute(
        {
          assetId: asset.id,
          expectedVersion: 1,
          disposedAt: '2026-06-15',
          proceeds: inr(11_000),
          proceedsBankAccountId: bank.id,
        },
        kit.ownerContext(),
      ),
    );
    expect(sold.asset).toMatchObject({
      status: 'disposed',
      disposedAt: '2026-06-15',
      disposalValue: inr(11_000),
    });
    const codes = new Map<string, string>(kit.accounts().map((a) => [a.id, a.code]));
    // Book value 12,000 - 2,000 = 10,000; proceeds 11,000: a 1,000 profit credited to 4320.
    expect(
      sold.journal.lines.map((l) => [
        codes.get(l.accountId) ?? '?',
        l.debit.amount,
        l.credit.amount,
      ]),
    ).toEqual([
      [codes.get(bank.accountId) ?? '?', '1100000', '0'],
      ['1510', '200000', '0'],
      ['1500', '0', '1200000'],
      ['4320', '0', '100000'],
    ]);
    const again = await kit.module.useCases.disposeFixedAsset.execute(
      { assetId: asset.id, disposedAt: '2026-07-01', proceeds: null },
      kit.ownerContext(),
    );
    expect(!again.ok && again.error.code).toBe('ACCT_FIXED_ASSET_DISPOSED');
    const missing = await kit.module.useCases.disposeFixedAsset.execute(
      { assetId: '00000000-0000-4000-8000-00000000dead', disposedAt: '2026-07-01', proceeds: null },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_FIXED_ASSET_NOT_FOUND');
  });
});
