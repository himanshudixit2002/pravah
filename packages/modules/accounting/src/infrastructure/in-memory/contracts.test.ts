import {
  FixedClock,
  Money,
  SequentialIdGenerator,
  asId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import { type IsoDate } from '../../domain/dates';
import { type AccountId } from '../../domain/ids';
import { Journal } from '../../domain/journal';
import { credit, debit } from '../../domain/journal-line';
import { accountRepositoryContract } from '../__contracts__/account-repository.contract';
import { journalRepositoryContract } from '../__contracts__/journal-repository.contract';
import { periodRepositoryContract } from '../__contracts__/period-repository.contract';
import { reportReadModelContract } from '../__contracts__/report-read-model.contract';
import { statementRepositoryContract } from '../__contracts__/statement-repository.contract';
import { createAccountingTestKit } from '../test-kit';

const OTHER = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') as OrganizationId;
const ACTOR = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
const CUSTOMER = '00000000-0000-4000-8000-00000000c001';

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
    const clock = new FixedClock('2026-04-15T09:00:00.000Z');
    return {
      journals: kit.deps.journals,
      periods: kit.deps.periods,
      organizationId: kit.organizationId,
      actorId: ACTOR,
      draft: (date: string, major: number, source?: { type: string; id: string }) => {
        const amount = Money.fromMajor(major, 'INR');
        const journal = Journal.create({
          id: kit.ids.next<'JournalId'>(),
          organizationId: kit.organizationId,
          journalDate: date as IsoDate,
          narration: `Journal ${date}`,
          lines: [
            debit(kit.account('expense_rent').id, amount),
            credit(kit.account('bank').id, amount),
          ],
          sourceType: source?.type ?? null,
          sourceId: source?.id ?? null,
          createdBy: ACTOR,
          createdAt: clock.now(),
        });
        if (!journal.ok) throw new Error('draft');
        return journal.value;
      },
      posting: async (date: IsoDate) => {
        const ensured = await kit.deps.periods.ensurePeriodFor(kit.organizationId, date, 4);
        if (!ensured.ok) throw new Error('period');
        return {
          periodId: ensured.value.period.id,
          fiscalYearLabel: ensured.value.fiscalYear.label,
          by: ACTOR,
          at: clock.now(),
        };
      },
      lockPeriodOf: async (date: IsoDate) => {
        const ensured = await kit.deps.periods.ensurePeriodFor(kit.organizationId, date, 4);
        if (!ensured.ok) throw new Error('period');
        await kit.deps.periods.lock(ensured.value.period, ACTOR, clock.now());
      },
    };
  },
  journalRepositoryContract,
  'in-memory',
);

describeContract(
  'PeriodRepository',
  () => {
    const kit = createAccountingTestKit();
    return { periods: kit.deps.periods, organizationId: kit.organizationId, actorId: ACTOR };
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
    return {
      statements: kit.deps.statements,
      organizationId: kit.organizationId,
      bankAccount,
      nextId: () => kit.ids.next(),
      newRule: (patch = {}) => ({
        id: kit.ids.next<'ReconciliationRuleId'>(),
        organizationId: kit.organizationId,
        bankAccountId: null,
        pattern: 'x',
        matchType: 'contains' as const,
        accountId: kit.account('expense_rent').id,
        partyType: null,
        priority: 100,
        isActive: true,
        version: 1,
        ...patch,
      }),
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
    const ar: AccountId = kit.account('ar').id;
    const sales: AccountId = kit.account('sales').id;
    const bank: AccountId = kit.account('bank').id;
    return {
      reports: kit.deps.reports,
      organizationId: kit.organizationId,
      ar,
      sales,
      bank,
      customerId: CUSTOMER,
      seed: async () => {
        await kit.post({
          date: '2026-04-10',
          narration: 'Invoice',
          sourceType: 'invoice',
          sourceId: 'inv-1',
          lines: [
            debit(ar, kit.inr(1_180), { partyType: 'customer', partyId: CUSTOMER }),
            credit(sales, kit.inr(1_180)),
          ],
        });
        await kit.post({
          date: '2026-05-20',
          narration: 'Receipt',
          sourceType: 'invoice_payment',
          sourceId: 'pay-1',
          lines: [
            debit(bank, kit.inr(500)),
            credit(ar, kit.inr(500), { partyType: 'customer', partyId: CUSTOMER }),
          ],
        });
      },
    };
  },
  reportReadModelContract,
  'in-memory',
);
