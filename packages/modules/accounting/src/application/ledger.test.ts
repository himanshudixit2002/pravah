import { asId, unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  TEST_OWNER,
  type AccountingTestKit,
} from '../infrastructure/test-kit';
import { type JournalLineInputDto } from '../contracts/journals';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });

describe('chart of accounts', () => {
  let kit: AccountingTestKit;
  beforeEach(() => {
    kit = createAccountingTestKit();
  });

  it('initializes from the business-type template idempotently and lists accounts', async () => {
    const first = await kit.module.useCases.initializeChart.execute({}, kit.ownerContext());
    expect(first.ok && first.value.templateKey).toBe('retail');
    expect(first.ok && first.value.created).toBeGreaterThan(40);
    const again = await kit.module.useCases.initializeChart.execute(
      { templateKey: 'retail' },
      kit.ownerContext(),
    );
    expect(again.ok && again.value.created).toBe(0);
    const food = await kit.module.useCases.initializeChart.execute(
      { templateKey: 'food' },
      kit.ownerContext(),
    );
    // Codes shared with retail already exist; only the food-specific ones (4020, 5230) are added.
    expect(food.ok && food.value.created).toBe(2);
    const list = await kit.module.queries.listAccounts.execute(
      { type: 'income' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(list.ok && list.value.every((a) => a.type === 'income')).toBe(true);
    const forbidden = await kit.module.useCases.initializeChart.execute(
      {},
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const anon = await kit.module.queries.listAccounts.execute({}, kit.anonymousContext());
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
    const platformAdmin = await kit.module.queries.listAccounts.execute(
      {},
      { ...kit.memberContext(TEST_ACCOUNTANT, []), isPlatformAdmin: true },
    );
    expect(platformAdmin.ok).toBe(true);
  });

  it('creates custom accounts with validation and unique codes', async () => {
    await kit.seedChart();
    const parent = kit.account('general_expense');
    const created = await kit.module.useCases.createAccount.execute(
      {
        code: '5199',
        name: 'Pooja Expenses',
        type: 'expense',
        groupKey: 'operating_expenses',
        parentId: parent.id,
      },
      kit.ownerContext(),
    );
    expect(created.ok && created.value).toMatchObject({
      code: '5199',
      normalBalance: 'debit',
      isSystem: false,
      parentId: parent.id,
    });
    const duplicate = await kit.module.useCases.createAccount.execute(
      { code: '5199', name: 'Again', type: 'expense', groupKey: 'operating_expenses' },
      kit.ownerContext(),
    );
    expect(!duplicate.ok && duplicate.error.code).toBe('ACCT_ACCOUNT_CODE_EXISTS');
    const wrongParent = await kit.module.useCases.createAccount.execute(
      { code: '5198', name: 'Odd', type: 'income', groupKey: 'sales', parentId: parent.id },
      kit.ownerContext(),
    );
    expect(!wrongParent.ok && wrongParent.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const missingParent = await kit.module.useCases.createAccount.execute(
      {
        code: '5197',
        name: 'Odd',
        type: 'expense',
        groupKey: 'sales',
        parentId: '00000000-0000-4000-8000-00000000dead',
      },
      kit.ownerContext(),
    );
    expect(!missingParent.ok && missingParent.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const invalid = await kit.module.useCases.createAccount.execute(
      { code: '', name: 'Bad', type: 'expense', groupKey: 'ops' },
      kit.ownerContext(),
    );
    expect(!invalid.ok && invalid.error.code).toBe('VALIDATION_FAILED');
    const badGroup = await kit.module.useCases.createAccount.execute(
      { code: '5196', name: 'Bad', type: 'expense', groupKey: 'Bad Group' },
      kit.ownerContext(),
    );
    expect(!badGroup.ok && badGroup.error.code).toBe('ACCT_INVALID_ACCOUNT');
  });
});

describe('manual journals', () => {
  let kit: AccountingTestKit;
  let lines: JournalLineInputDto[];
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    lines = [
      { accountId: kit.account('expense_rent').id, debit: inr(10_000) },
      { accountId: kit.account('bank').id, credit: inr(10_000) },
    ];
  });

  it('posts a balanced journal with a number, period and event', async () => {
    const posted = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'April rent', lines },
      kit.ownerContext(),
    );
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    expect(posted.value).toMatchObject({
      status: 'posted',
      number: 'JV/2026-27/0001',
      sourceType: 'manual',
      sourceId: null,
      postedBy: TEST_OWNER,
    });
    expect(posted.value.periodId).not.toBeNull();
    expect(posted.value.totalDebit).toEqual(inr(10_000));
    expect(kit.bus.ofName('JournalPosted')).toHaveLength(1);
    expect(kit.bus.ofName('JournalPosted')[0]?.payload).toMatchObject({
      journalId: posted.value.id,
      sourceType: 'manual',
      totalDebit: inr(10_000),
    });
    const second = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-05-01', narration: 'May rent', lines },
      kit.ownerContext(),
    );
    expect(second.ok && second.value.number).toBe('JV/2026-27/0002');
    const nextYear = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2027-04-01', narration: 'Next FY', lines },
      kit.ownerContext(),
    );
    expect(nextYear.ok && nextYear.value.number).toBe('JV/2027-28/0001');
    const years = await kit.module.queries.listFiscalYears.execute({}, kit.ownerContext());
    expect(years.ok && years.value.map((y) => y.label)).toEqual(['2026-27', '2027-28']);
    const got = await kit.module.queries.getJournal.execute(
      { journalId: posted.value.id },
      kit.ownerContext(),
    );
    expect(got.ok && got.value.number).toBe('JV/2026-27/0001');
    const page = await kit.module.queries.listJournals.execute({ limit: 2 }, kit.ownerContext());
    expect(page.ok && page.value.items.map((j) => j.number)).toEqual([
      'JV/2027-28/0001',
      'JV/2026-27/0002',
    ]);
    expect(page.ok && page.value.nextCursor).not.toBeNull();
    const rest = await kit.module.queries.listJournals.execute(
      { limit: 2, cursor: page.ok ? (page.value.nextCursor ?? undefined) : undefined },
      kit.ownerContext(),
    );
    expect(rest.ok && rest.value.items.map((j) => j.number)).toEqual(['JV/2026-27/0001']);
    const filtered = await kit.module.queries.listJournals.execute(
      { from: '2026-05-01', to: '2026-05-31', status: 'posted', sourceType: 'manual' },
      kit.ownerContext(),
    );
    expect(filtered.ok && filtered.value.items).toHaveLength(1);
  });

  it('rejects unbalanced, unknown-account, inactive-account and unauthorised postings', async () => {
    const unbalanced = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-04-10',
        narration: 'x',
        lines: [
          { accountId: kit.account('expense_rent').id, debit: inr(10) },
          { accountId: kit.account('bank').id, credit: inr(9) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!unbalanced.ok && unbalanced.error.code).toBe('ACCT_JOURNAL_UNBALANCED');
    const unknown = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-04-10',
        narration: 'x',
        lines: [
          { accountId: '00000000-0000-4000-8000-00000000dead', debit: inr(10) },
          { accountId: kit.account('bank').id, credit: inr(10) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const rent = kit.account('expense_rent');
    kit.db.accounts.set(rent.id, { ...rent, isActive: false });
    const inactive = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'x', lines },
      kit.ownerContext(),
    );
    expect(!inactive.ok && inactive.error.code).toBe('ACCT_ACCOUNT_INACTIVE');
    kit.db.accounts.set(rent.id, rent);
    const viewer = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'x', lines },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    const bothSides = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-04-10',
        narration: 'x',
        lines: [
          { accountId: rent.id, debit: inr(10), credit: inr(10) },
          { accountId: kit.account('bank').id, credit: inr(10) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!bothSides.ok && bothSides.error.code).toBe('VALIDATION_FAILED');
    const otherBranch = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-04-10',
        narration: 'x',
        lines,
        branchId: '00000000-0000-4000-8000-00000000b002',
      },
      kit.memberContext(
        TEST_ACCOUNTANT,
        ['ledger.post'],
        [asId<'BranchId'>('00000000-0000-4000-8000-00000000b001')],
      ),
    );
    expect(!otherBranch.ok && otherBranch.error.code).toBe('FORBIDDEN');
  });

  it('idempotency key returns the first posting', async () => {
    const first = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'x', lines, idempotencyKey: 'req-1' },
      kit.ownerContext(),
    );
    const second = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'x', lines, idempotencyKey: 'req-1' },
      kit.ownerContext(),
    );
    expect(first.ok && second.ok && first.value.id).toBe(second.ok ? second.value.id : null);
    expect(kit.db.journals.size).toBe(1);
  });

  it('drafts and approval: author cannot approve, a second person can, owner may self-approve', async () => {
    kit.updateSettings({ requireJournalApproval: true });
    const accountant = kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']);
    const pending = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-10', narration: 'Needs approval', lines },
      accountant,
    );
    expect(pending.ok && pending.value.status).toBe('pending_approval');
    expect(pending.ok && pending.value.number).toBeNull();
    if (!pending.ok) return;
    const self = await kit.module.useCases.approveJournal.execute(
      { journalId: pending.value.id },
      accountant,
    );
    expect(!self.ok && self.error.code).toBe('FORBIDDEN');
    const stale = await kit.module.useCases.approveJournal.execute(
      { journalId: pending.value.id, expectedVersion: 99 },
      kit.ownerContext(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const approved = await kit.module.useCases.approveJournal.execute(
      { journalId: pending.value.id, expectedVersion: pending.value.version },
      kit.ownerContext(),
    );
    expect(approved.ok && approved.value.status).toBe('posted');
    expect(approved.ok && approved.value.number).toBe('JV/2026-27/0001');
    const again = await kit.module.useCases.approveJournal.execute(
      { journalId: pending.value.id },
      kit.ownerContext(),
    );
    expect(!again.ok && again.error.code).toBe('ACCT_JOURNAL_IMMUTABLE');
    const draft = await kit.module.useCases.postManualJournal.execute(
      { journalDate: '2026-04-11', narration: 'Draft', lines, saveAsDraft: true },
      kit.ownerContext(),
    );
    expect(draft.ok && draft.value.status).toBe('draft');
    const ownerSelf = await kit.module.useCases.approveJournal.execute(
      { journalId: draft.ok ? draft.value.id : '' },
      kit.ownerContext(),
    );
    expect(ownerSelf.ok && ownerSelf.value.status).toBe('posted');
    const missing = await kit.module.useCases.approveJournal.execute(
      { journalId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_JOURNAL_NOT_FOUND');
  });

  it('reversal mirrors the lines, marks the original and cannot repeat', async () => {
    const posted = unwrapOrThrow(
      await kit.module.useCases.postManualJournal.execute(
        { journalDate: '2026-04-10', narration: 'Rent', lines },
        kit.ownerContext(),
      ),
    );
    const reversed = await kit.module.useCases.reverseJournal.execute(
      { journalId: posted.id, reason: 'wrong month' },
      kit.ownerContext(),
    );
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    expect(reversed.value).toMatchObject({
      status: 'posted',
      reversesJournalId: posted.id,
      sourceType: 'reversal',
      sourceId: posted.id,
      journalDate: '2026-04-15',
    });
    expect(reversed.value.lines.map((l) => [l.debit.amount, l.credit.amount])).toEqual([
      ['0', '1000000'],
      ['1000000', '0'],
    ]);
    const original = unwrapOrThrow(
      await kit.module.queries.getJournal.execute({ journalId: posted.id }, kit.ownerContext()),
    );
    expect(original.status).toBe('reversed');
    expect(original.reversedByJournalId).toBe(reversed.value.id);
    const twice = await kit.module.useCases.reverseJournal.execute(
      { journalId: posted.id, reason: 'again' },
      kit.ownerContext(),
    );
    expect(!twice.ok && twice.error.code).toBe('ACCT_JOURNAL_ALREADY_REVERSED');
    const tb = unwrapOrThrow(
      await kit.module.queries.getTrialBalance.execute(
        { from: '2026-04-01', to: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect(
      tb.rows.find((r) => r.accountId === kit.account('expense_rent').id)?.closingDebit,
    ).toEqual(inr(0));
    const dated = await kit.module.useCases.reverseJournal.execute(
      { journalId: reversed.value.id, reason: 'undo', journalDate: '2026-04-20' },
      kit.ownerContext(),
    );
    expect(dated.ok && dated.value.journalDate).toBe('2026-04-20');
    const missing = await kit.module.useCases.reverseJournal.execute(
      { journalId: '00000000-0000-4000-8000-00000000dead', reason: 'x' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_JOURNAL_NOT_FOUND');
  });
});

describe('periods', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
  });

  it('locks and unlocks periods and refuses postings into locked ones', async () => {
    const ensured = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2026-04-10' }, kit.ownerContext()),
    );
    expect(ensured.fiscalYear.label).toBe('2026-27');
    expect(ensured.period).toMatchObject({
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      status: 'open',
    });
    const periods = unwrapOrThrow(
      await kit.module.queries.listPeriods.execute(
        { fiscalYearId: ensured.fiscalYear.id },
        kit.ownerContext(),
      ),
    );
    expect(periods).toHaveLength(12);
    const forbidden = await kit.module.useCases.lockPeriod.execute(
      { periodId: ensured.period.id },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const locked = await kit.module.useCases.lockPeriod.execute(
      { periodId: ensured.period.id },
      kit.memberContext(TEST_ACCOUNTANT, ['period.lock']),
    );
    expect(locked.ok && locked.value).toMatchObject({
      status: 'locked',
      lockedBy: TEST_ACCOUNTANT,
    });
    expect(kit.bus.ofName('PeriodLocked')).toHaveLength(1);
    const twice = await kit.module.useCases.lockPeriod.execute(
      { periodId: ensured.period.id },
      kit.ownerContext(),
    );
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE_TRANSITION');
    const refused = await kit.module.useCases.postManualJournal.execute(
      {
        journalDate: '2026-04-20',
        narration: 'late',
        lines: [
          { accountId: kit.account('expense_rent').id, debit: inr(1) },
          { accountId: kit.account('bank').id, credit: inr(1) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!refused.ok && refused.error.code).toBe('ACCT_PERIOD_LOCKED');
    const nextMonth = await kit.postSimple('2026-05-02', 'expense_rent', 'bank', 1);
    expect(nextMonth.status).toBe('posted');
    const unlocked = await kit.module.useCases.unlockPeriod.execute(
      { periodId: ensured.period.id },
      kit.ownerContext(),
    );
    expect(unlocked.ok && unlocked.value.status).toBe('open');
    const ok = await kit.postSimple('2026-04-20', 'expense_rent', 'bank', 1);
    expect(ok.status).toBe('posted');
    const missing = await kit.module.useCases.lockPeriod.execute(
      { periodId: '00000000-0000-4000-8000-00000000dead' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_PERIOD_NOT_FOUND');
  });
});
