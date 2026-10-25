import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyEventHandler,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  Money,
  SequentialIdGenerator,
  asId,
  createActorContext,
  unwrapOrThrow,
  type ActorContext,
  type BranchId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type Account } from '../domain/account';
import { AccountMapping } from '../domain/account-mapping';
import { type BankAccount } from '../domain/bank';
import { type ChartTemplateKey } from '../domain/chart-templates';
import { isoDate, type IsoDate } from '../domain/dates';
import { type AccountId } from '../domain/ids';
import { type Journal } from '../domain/journal';
import { credit, debit, type JournalLineInput } from '../domain/journal-line';
import { type AccountingSettings } from '../domain/settings';
import { initializeChart } from '../application/initialize-chart';
import { postJournal, draftJournal } from '../application/posting';
import { createInMemoryAccounting, type InMemoryAccounting } from './factories';

export const TEST_ORG = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
) as OrganizationId;
export const TEST_OWNER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const TEST_ACCOUNTANT = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000002') as UserId;
export const TEST_BRANCH = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as BranchId;

export interface AccountingTestKit extends InMemoryAccounting {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly organizationId: OrganizationId;
  /** Attach handlers so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
  ownerContext(): ActorContext;
  memberContext(
    userId: UserId,
    permissions: readonly string[],
    branchIds?: readonly BranchId[] | null,
  ): ActorContext;
  anonymousContext(): ActorContext;
  /** Seeds the chart from a template and returns the accounts. */
  seedChart(template?: ChartTemplateKey): Promise<readonly Account[]>;
  accounts(): readonly Account[];
  account(systemKey: string): Account;
  mapping(): AccountMapping;
  updateSettings(patch: Partial<AccountingSettings>): void;
  /** Posts a balanced journal straight through the posting service (no permission checks). */
  post(input: {
    date: string;
    narration: string;
    lines: readonly JournalLineInput[];
    sourceType?: string;
    sourceId?: string;
  }): Promise<Journal>;
  /** Shorthand: Dr one account / Cr another. */
  postSimple(
    date: string,
    debitKey: string,
    creditKey: string,
    major: number,
    narration?: string,
  ): Promise<Journal>;
  createBankAccount(name?: string, openingMajor?: number): Promise<BankAccount>;
  inr(major: number | string): Money;
}

/** In-memory module plus deterministic fakes and seeded tenant, for this module's and other modules' tests. */
export function createAccountingTestKit(
  options: { now?: string; seed?: number } = {},
): AccountingTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-15T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const processed = new InMemoryProcessedEventStore();
  const inMemory = createInMemoryAccounting({ clock, ids, publisher: bus });
  const organizationId = TEST_ORG;
  const context = (
    userId: UserId | null,
    permissions: '*' | readonly string[],
    branchIds: readonly BranchId[] | null = null,
  ): ActorContext =>
    createActorContext({
      organizationId,
      actorId: userId,
      permissions,
      branchIds,
      clock,
      logger,
      correlationId: 'test',
    });
  const kit: AccountingTestKit = {
    ...inMemory,
    clock,
    ids,
    logger,
    bus,
    organizationId,
    subscribe(handlers) {
      bus.attach(new EventDispatcher(handlers, processed, logger));
    },
    ownerContext: () => context(TEST_OWNER, '*'),
    memberContext: (userId, permissions, branchIds = null) =>
      context(userId, permissions, branchIds),
    anonymousContext: () => context(null, []),
    async seedChart(template = 'retail') {
      unwrapOrThrow(await initializeChart(inMemory.deps, organizationId, template));
      return kit.accounts();
    },
    accounts: () =>
      [...inMemory.db.accounts.values()].filter((a) => a.organizationId === organizationId),
    account(systemKey) {
      const found = kit.accounts().find((a) => a.systemKey === systemKey);
      if (!found)
        throw new Error(`no account with system key ${systemKey}; call seedChart() first`);
      return found;
    },
    mapping: () => AccountMapping.fromAccounts(kit.accounts()),
    updateSettings: (patch) => inMemory.settings.set(organizationId, patch),
    async post(input) {
      const journal = unwrapOrThrow(
        draftJournal(ids, {
          organizationId,
          journalDate: isoDate(input.date),
          narration: input.narration,
          lines: input.lines,
          sourceType: input.sourceType ?? null,
          sourceId: input.sourceId ?? null,
          createdBy: TEST_OWNER,
          createdAt: clock.now(),
        }),
      );
      return unwrapOrThrow(
        await postJournal(
          inMemory.deps,
          journal,
          inMemory.db.settingsOf(organizationId).fiscalYearStartMonth,
          { actorId: TEST_OWNER, correlationId: 'test', clock },
        ),
      );
    },
    postSimple(date, debitKey, creditKey, major, narration = `${debitKey} / ${creditKey}`) {
      const amount = Money.fromMajor(major, 'INR');
      return kit.post({
        date,
        narration,
        lines: [debit(kit.account(debitKey).id, amount), credit(kit.account(creditKey).id, amount)],
      });
    },
    async createBankAccount(name = 'HDFC Current', openingMajor = 0) {
      const dto = unwrapOrThrow(
        await inMemory.module.useCases.createBankAccount.execute(
          {
            name,
            bankName: 'HDFC',
            accountNumber: '50100123456789',
            openingBalance: Money.fromMajor(openingMajor, 'INR').toJSON(),
            openingBalanceDate: '2026-04-01',
          },
          kit.ownerContext(),
        ),
      );
      const bank = inMemory.db.bankAccounts.get(asId<'BankAccountId'>(dto.id));
      if (!bank) throw new Error('bank account missing');
      return bank;
    },
    inr: (major) => Money.fromMajor(major, 'INR'),
  };
  return kit;
}

export function accountIdOf(kit: AccountingTestKit, systemKey: string): AccountId {
  return kit.account(systemKey).id;
}

export function day(value: string): IsoDate {
  return isoDate(value);
}
