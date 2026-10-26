import { asId, unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  TEST_ACCOUNTANT,
  TEST_OWNER,
  createAccountingTestKit,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });
const SECOND_ACCOUNTANT = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000003');
const POSTER = ['ledger.post', 'ledger.view'];

describe('accounts and the accounting policy', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
  });

  it('renames and deactivates custom accounts, protects system ones and checks versions', async () => {
    const custom = unwrapOrThrow(
      await kit.module.useCases.createAccount.execute(
        {
          code: '5199',
          name: 'Courier',
          type: 'expense',
          groupKey: 'operating_expenses',
          systemKey: 'expense_courier',
        },
        kit.ownerContext(),
      ),
    );
    expect(kit.mapping().expenseFor('courier')).toEqual({ ok: true, value: custom.id });
    const again = await kit.module.useCases.createAccount.execute(
      {
        code: '5198',
        name: 'Courier two',
        type: 'expense',
        groupKey: 'operating_expenses',
        systemKey: 'expense_courier',
      },
      kit.ownerContext(),
    );
    expect(!again.ok && again.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const renamed = unwrapOrThrow(
      await kit.module.useCases.updateAccount.execute(
        { accountId: custom.id, expectedVersion: 1, name: 'Couriers', isActive: false },
        kit.ownerContext(),
      ),
    );
    expect(renamed).toMatchObject({ name: 'Couriers', isActive: false, version: 2, code: '5199' });
    const stale = await kit.module.useCases.updateAccount.execute(
      { accountId: custom.id, expectedVersion: 1, name: 'Stale' },
      kit.ownerContext(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const rent = kit.account('expense_rent');
    const protectedAccount = await kit.module.useCases.updateAccount.execute(
      { accountId: rent.id, expectedVersion: rent.version, isActive: false },
      kit.ownerContext(),
    );
    expect(!protectedAccount.ok && protectedAccount.error.code).toBe(
      'ACCT_SYSTEM_ACCOUNT_PROTECTED',
    );
    const wrongParent = await kit.module.useCases.updateAccount.execute(
      { accountId: rent.id, expectedVersion: rent.version, parentId: kit.account('sales').id },
      kit.ownerContext(),
    );
    expect(!wrongParent.ok && wrongParent.error.code).toBe('ACCT_INVALID_ACCOUNT');
    const missing = await kit.module.useCases.updateAccount.execute(
      { accountId: '00000000-0000-4000-8000-00000000dead', expectedVersion: 1, name: 'Ghost' },
      kit.ownerContext(),
    );
    expect(!missing.ok && missing.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const viewer = await kit.module.useCases.updateAccount.execute(
      { accountId: rent.id, expectedVersion: rent.version, name: 'Viewer edit' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
  });

  it('saves the policy with optimistic versions and refuses accountants and bad values', async () => {
    const initial = unwrapOrThrow(
      await kit.module.queries.getAccountingSettings.execute(
        {},
        kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
      ),
    );
    expect(initial).toMatchObject({
      requireJournalApproval: false,
      policyVersion: 0,
      fiscalYearStartMonth: 4,
    });
    const saved = unwrapOrThrow(
      await kit.module.useCases.updateAccountingPolicy.execute(
        {
          expectedVersion: 0,
          requireJournalApproval: true,
          loyaltyPointValue: { amount: '25', currency: 'INR' },
        },
        kit.ownerContext(),
      ),
    );
    expect(saved).toMatchObject({
      requireJournalApproval: true,
      policyVersion: 1,
      loyaltyPointValue: { amount: '25' },
    });
    const stale = await kit.module.useCases.updateAccountingPolicy.execute(
      {
        expectedVersion: 0,
        requireJournalApproval: false,
        loyaltyPointValue: { amount: '0', currency: 'INR' },
      },
      kit.ownerContext(),
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const tooMuch = await kit.module.useCases.updateAccountingPolicy.execute(
      {
        expectedVersion: 1,
        requireJournalApproval: false,
        loyaltyPointValue: { amount: '100001', currency: 'INR' },
      },
      kit.ownerContext(),
    );
    expect(!tooMuch.ok && tooMuch.error.code).toBe('ACCT_SETTINGS_INVALID');
    const accountant = await kit.module.useCases.updateAccountingPolicy.execute(
      {
        expectedVersion: 1,
        requireJournalApproval: false,
        loyaltyPointValue: { amount: '0', currency: 'INR' },
      },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post', 'period.lock']),
    );
    expect(!accountant.ok && accountant.error.code).toBe('FORBIDDEN');
  });
});

describe('maker-checker', () => {
  let kit: AccountingTestKit;
  const lines = () => [
    { accountId: kit.account('expense_rent').id, debit: inr(500) },
    { accountId: kit.account('bank').id, credit: inr(500) },
  ];
  beforeEach(async () => {
    kit = createAccountingTestKit();
    await kit.seedChart();
    kit.updateSettings({ requireJournalApproval: true });
  });

  it('a draft author cannot post their own draft while approval is required; another person can', async () => {
    const author = kit.memberContext(TEST_ACCOUNTANT, POSTER);
    const draft = unwrapOrThrow(
      await kit.module.useCases.postManualJournal.execute(
        { journalDate: '2026-04-10', narration: 'Draft rent', lines: lines(), saveAsDraft: true },
        author,
      ),
    );
    expect(draft.status).toBe('draft');
    const self = await kit.module.useCases.approveJournal.execute({ journalId: draft.id }, author);
    expect(!self.ok && self.error.code).toBe('FORBIDDEN');
    const checked = unwrapOrThrow(
      await kit.module.useCases.approveJournal.execute(
        { journalId: draft.id, expectedVersion: 1 },
        kit.memberContext(SECOND_ACCOUNTANT, POSTER),
      ),
    );
    expect(checked).toMatchObject({ status: 'posted', number: 'JV/2026-27/0001' });
  });

  it('the checker sends a pending journal back as a draft; posted journals cannot be rejected', async () => {
    const pending = unwrapOrThrow(
      await kit.module.useCases.postManualJournal.execute(
        { journalDate: '2026-04-10', narration: 'Pending rent', lines: lines() },
        kit.memberContext(TEST_ACCOUNTANT, POSTER),
      ),
    );
    expect(pending.status).toBe('pending_approval');
    const rejected = unwrapOrThrow(
      await kit.module.useCases.rejectJournal.execute(
        { journalId: pending.id, expectedVersion: 2, reason: 'wrong month' },
        kit.memberContext(SECOND_ACCOUNTANT, POSTER),
      ),
    );
    expect(rejected).toMatchObject({ status: 'draft', version: 3, number: null });
    expect(kit.logger.records.some((r) => r.message === 'journal sent back to its author')).toBe(
      true,
    );
    const owner = unwrapOrThrow(
      await kit.module.useCases.approveJournal.execute(
        { journalId: pending.id },
        kit.ownerContext(),
      ),
    );
    expect(owner.status).toBe('posted');
    const late = await kit.module.useCases.rejectJournal.execute(
      { journalId: pending.id },
      kit.ownerContext(),
    );
    expect(!late.ok && late.error.code).toBe('ACCT_JOURNAL_IMMUTABLE');
    expect(TEST_OWNER).not.toBe(TEST_ACCOUNTANT);
  });
});
