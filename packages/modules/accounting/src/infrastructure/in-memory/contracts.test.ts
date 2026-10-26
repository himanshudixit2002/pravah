import { Money, SequentialIdGenerator, asId, unwrapOrThrow } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  categorizationSourceId,
  maskAccountNumber,
  type BankStatementLine,
} from '../../domain/bank';
import { isoDate, toIsoDate } from '../../domain/dates';
import { disposalLines, disposeAsset, type FixedAsset } from '../../domain/fixed-asset';
import { JOURNAL_SOURCE_TYPES, Journal } from '../../domain/journal';
import { credit, debit, type JournalLineInput } from '../../domain/journal-line';
import { type MatchStatementLineCommand, type PostJournalOptions } from '../../domain/ports';
import { accountRepositoryContract } from '../__contracts__/account-repository.contract';
import { bankAccountRepositoryContract } from '../__contracts__/bank-account-repository.contract';
import { fixedAssetRepositoryContract } from '../__contracts__/fixed-asset-repository.contract';
import { journalRepositoryContract } from '../__contracts__/journal-repository.contract';
import { periodRepositoryContract } from '../__contracts__/period-repository.contract';
import { reportReadModelContract } from '../__contracts__/report-read-model.contract';
import { statementRepositoryContract } from '../__contracts__/statement-repository.contract';
import { TEST_OWNER, createAccountingTestKit, type AccountingTestKit } from '../test-kit';

const OTHER = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const CUSTOMER = '00000000-0000-4000-8000-00000000c001';
const BRANCH = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b002');

/** Posting options for the open period of `date` in the kit's organisation. */
async function postingFor(kit: AccountingTestKit, date: string): Promise<PostJournalOptions> {
  const ensured = unwrapOrThrow(
    await kit.deps.periods.ensurePeriodFor(kit.organizationId, isoDate(date), 4),
  );
  return {
    periodId: ensured.period.id,
    fiscalYearLabel: ensured.fiscalYear.label,
    by: TEST_OWNER,
    at: kit.clock.now(),
    correlationId: 'contract',
    causationId: null,
  };
}

function journalOf(
  kit: AccountingTestKit,
  date: string,
  lines: readonly JournalLineInput[],
  source: { type: string | null; id: string | null } = { type: null, id: null },
): Journal {
  return unwrapOrThrow(
    Journal.create({
      id: kit.ids.next<'JournalId'>(),
      organizationId: kit.organizationId,
      journalDate: isoDate(date),
      narration: `Journal ${date}`,
      lines,
      sourceType: source.type,
      sourceId: source.id,
      createdBy: TEST_OWNER,
      createdAt: kit.clock.now(),
    }),
  );
}

describeContract(
  'AccountRepository',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    const ids = new SequentialIdGenerator('11111111-0000-4000-8000-');
    return {
      accounts: kit.deps.accounts,
      organizationId: kit.organizationId,
      otherOrganizationId: OTHER,
      newRecord: (patch = {}) => ({
        id: ids.next<'AccountId'>(),
        organizationId: kit.organizationId,
        code: '9000',
        name: 'Custom',
        type: 'expense' as const,
        groupKey: 'ops',
        parentId: null,
        isSystem: false,
        systemKey: null,
        normalBalance: 'debit' as const,
        isBank: false,
        isCash: false,
        currency: 'INR',
        ...patch,
      }),
    };
  },
  accountRepositoryContract,
  'in-memory',
);

describeContract(
  'JournalRepository',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    return {
      journals: kit.deps.journals,
      organizationId: kit.organizationId,
      actorId: TEST_OWNER,
      draft: (date: string, major: number, source?: { type: string; id: string }) =>
        journalOf(
          kit,
          date,
          [
            debit(kit.account('expense_rent').id, kit.inr(major)),
            credit(kit.account('bank').id, kit.inr(major)),
          ],
          { type: source?.type ?? null, id: source?.id ?? null },
        ),
      posting: (date: string) => postingFor(kit, date),
      lockPeriodOf: async (date: string) => {
        const ensured = unwrapOrThrow(
          await kit.deps.periods.ensurePeriodFor(kit.organizationId, isoDate(date), 4),
        );
        unwrapOrThrow(
          await kit.deps.periods.lock(ensured.period, {
            by: TEST_OWNER,
            at: kit.clock.now(),
            correlationId: 'contract',
          }),
        );
      },
      newJournalId: () => kit.ids.next<'JournalId'>(),
    };
  },
  journalRepositoryContract,
  'in-memory',
);

describeContract(
  'PeriodRepository',
  () => {
    const kit = createAccountingTestKit();
    return { periods: kit.deps.periods, organizationId: kit.organizationId, actorId: TEST_OWNER };
  },
  periodRepositoryContract,
  'in-memory',
);

describeContract(
  'StatementRepository',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    const bankAccount = await kit.createBankAccount();
    const categoryAccountId = kit.account('expense_utilities').id;
    const categorizeCommand = async (
      line: BankStatementLine,
    ): Promise<MatchStatementLineCommand> => {
      const amount = line.debit.isPositive() ? line.debit : line.credit;
      const id = kit.ids.next<'JournalId'>();
      const journal = unwrapOrThrow(
        Journal.create({
          id,
          organizationId: kit.organizationId,
          journalDate: line.txnDate,
          narration: line.narration,
          lines: [debit(categoryAccountId, amount), credit(bankAccount.accountId, amount)],
          sourceType: JOURNAL_SOURCE_TYPES.statement,
          sourceId: categorizationSourceId(line.id, id),
          createdBy: TEST_OWNER,
          createdAt: kit.clock.now(),
        }),
      );
      return {
        line,
        action: 'categorize',
        journalId: null,
        paymentId: null,
        category: { accountId: categoryAccountId, partyType: null, partyId: null },
        journal,
        posting: await postingFor(kit, line.txnDate),
      };
    };
    const unmatchCommand = async (line: BankStatementLine): Promise<MatchStatementLineCommand> => {
      if (line.matchedJournalId === null) throw new Error('line is not matched to a journal');
      const matched = unwrapOrThrow(
        await kit.deps.journals.findById(kit.organizationId, line.matchedJournalId),
      );
      if (matched === null) throw new Error('no matched journal');
      const today = toIsoDate(kit.clock.now());
      const reversal = unwrapOrThrow(
        matched.reverse({
          id: kit.ids.next<'JournalId'>(),
          journalDate: today,
          reason: 'statement line unmatched',
          createdBy: TEST_OWNER,
          createdAt: kit.clock.now(),
        }),
      );
      return {
        line,
        action: 'unmatch',
        journalId: null,
        paymentId: null,
        category: null,
        journal: reversal,
        posting: await postingFor(kit, today),
      };
    };
    return {
      statements: kit.deps.statements,
      organizationId: kit.organizationId,
      bankAccount,
      categoryAccountId,
      nextId: <B extends string>() => kit.ids.next<B>(),
      newRule: (patch = {}) => ({
        id: kit.ids.next<'ReconciliationRuleId'>(),
        organizationId: kit.organizationId,
        bankAccountId: null,
        pattern: 'x',
        matchType: 'contains' as const,
        amount: null,
        amountTolerance: Money.zero('INR'),
        direction: null,
        accountId: kit.account('expense_rent').id,
        partyType: null,
        partyId: null,
        priority: 100,
        isActive: true,
        version: 1,
        ...patch,
      }),
      postJournal: (date: string, major: number, touchesBank: boolean) => {
        const other = touchesBank ? bankAccount.accountId : kit.account('cash').id;
        return kit.post({
          date,
          narration: 'Receipt',
          lines: [debit(other, kit.inr(major)), credit(kit.account('ar').id, kit.inr(major))],
        });
      },
      categorizeCommand,
      unmatchCommand,
    };
  },
  statementRepositoryContract,
  'in-memory',
);

describeContract(
  'ReportReadModel',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    const ar = kit.account('ar').id;
    const sales = kit.account('sales').id;
    const bank = kit.account('bank').id;
    const retained = kit.account('retained_earnings').id;
    const customer = { partyType: 'customer' as const, partyId: CUSTOMER };
    return {
      reports: kit.deps.reports,
      organizationId: kit.organizationId,
      ar,
      sales,
      bank,
      retained,
      branchId: BRANCH,
      customerId: CUSTOMER,
      seed: async () => {
        await kit.post({
          date: '2026-04-10',
          narration: 'Invoice',
          sourceType: 'invoice',
          sourceId: 'inv-1',
          lines: [debit(ar, kit.inr(1_180), customer), credit(sales, kit.inr(1_180))],
        });
        await kit.post({
          date: '2026-05-20',
          narration: 'Receipt',
          sourceType: 'invoice_payment',
          sourceId: 'pay-1',
          lines: [debit(bank, kit.inr(500)), credit(ar, kit.inr(500), customer)],
        });
        await kit.post({
          date: '2026-05-25',
          narration: 'Branch sale',
          lines: [
            debit(bank, kit.inr(200), { branchId: BRANCH }),
            credit(sales, kit.inr(200), { branchId: BRANCH }),
          ],
        });
        await kit.post({
          date: '2027-03-31',
          narration: 'Closing',
          sourceType: JOURNAL_SOURCE_TYPES.closing,
          sourceId: 'fy-2026-27',
          lines: [debit(sales, kit.inr(1_380)), credit(retained, kit.inr(1_380))],
        });
      },
    };
  },
  reportReadModelContract,
  'in-memory',
);

describeContract(
  'FixedAssetRepository',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    await kit.createBankAccount();
    const newAsset = (patch: Partial<FixedAsset> = {}): FixedAsset => ({
      id: kit.ids.next<'FixedAssetId'>(),
      organizationId: kit.organizationId,
      name: 'Laptop',
      assetAccountId: kit.account('fixed_assets').id,
      depreciationAccountId: kit.account('depreciation_expense').id,
      accumulatedAccountId: kit.account('accumulated_depreciation').id,
      cost: kit.inr(60_000),
      salvage: Money.zero('INR'),
      purchaseDate: isoDate('2026-04-01'),
      method: 'slm',
      lifeYears: 5,
      rateBasisPoints: null,
      status: 'active',
      disposedAt: null,
      disposalValue: null,
      version: 1,
      createdAt: kit.clock.now(),
      updatedAt: kit.clock.now(),
      ...patch,
    });
    return {
      assets: kit.deps.fixedAssets,
      organizationId: kit.organizationId,
      newAsset,
      acquisition: async (asset: FixedAsset) => ({
        journal: journalOf(kit, asset.purchaseDate, [
          debit(asset.assetAccountId, asset.cost),
          credit(kit.account('bank').id, asset.cost),
        ]),
        posting: await postingFor(kit, asset.purchaseDate),
      }),
      depreciation: async (asset: FixedAsset, periodStart: string, amount: Money) => {
        const posting = await postingFor(kit, periodStart);
        return {
          periodId: posting.periodId,
          posting,
          journal: journalOf(kit, periodStart, [
            debit(asset.depreciationAccountId, amount),
            credit(asset.accumulatedAccountId, amount),
          ]),
        };
      },
      disposal: async (asset: FixedAsset, date: string) => {
        const disposed = unwrapOrThrow(
          disposeAsset(asset, {
            at: isoDate(date),
            value: Money.zero('INR'),
            now: kit.clock.now(),
          }),
        );
        const lines = unwrapOrThrow(
          disposalLines({
            asset,
            accumulated: Money.zero('INR'),
            proceeds: Money.zero('INR'),
            proceedsAccountId: null,
            gainLossAccountId: kit.account('asset_disposal').id,
          }),
        );
        return {
          asset: disposed,
          journal: journalOf(kit, date, lines),
          posting: await postingFor(kit, date),
        };
      },
    };
  },
  fixedAssetRepositoryContract,
  'in-memory',
);

describeContract(
  'BankAccountRepository',
  async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    return {
      banks: kit.deps.bankAccounts,
      organizationId: kit.organizationId,
      defaultBankLedger: kit.account('bank').id,
      expenseLedger: kit.account('expense_rent').id,
      newBank: (accountId, patch = {}) => ({
        id: kit.ids.next<'BankAccountId'>(),
        organizationId: kit.organizationId,
        accountId,
        name: 'Bank',
        bankName: 'HDFC',
        accountNumberMasked: maskAccountNumber('50100123456789'),
        ifsc: 'HDFC0001234',
        upiId: null,
        openingBalance: Money.zero('INR'),
        currency: 'INR',
        isPettyCash: false,
        ...patch,
      }),
      newLedger: (code: string) => ({
        id: kit.ids.next<'AccountId'>(),
        organizationId: kit.organizationId,
        code,
        name: `Bank ${code}`,
        type: 'asset' as const,
        groupKey: 'bank',
        parentId: null,
        isSystem: false,
        systemKey: null,
        normalBalance: 'debit' as const,
        isBank: true,
        isCash: false,
        currency: 'INR',
      }),
      openingJournal: async (ledgerAccountId, major) => ({
        journal: journalOf(kit, '2026-04-01', [
          debit(ledgerAccountId, kit.inr(major)),
          credit(kit.account('opening_balance_equity').id, kit.inr(major)),
        ]),
        posting: await postingFor(kit, '2026-04-01'),
      }),
    };
  },
  bankAccountRepositoryContract,
  'in-memory',
);
