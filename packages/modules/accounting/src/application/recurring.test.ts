import { unwrapOrThrow } from '@pravah/kernel';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createAccountingTestKit,
  TEST_ACCOUNTANT,
  type AccountingTestKit,
} from '../infrastructure/test-kit';

const inr = (major: number) => ({ amount: String(Math.round(major * 100)), currency: 'INR' });

describe('recurring journals', () => {
  let kit: AccountingTestKit;
  beforeEach(async () => {
    kit = createAccountingTestKit({ now: '2026-04-15T09:00:00.000Z' });
    await kit.seedChart();
  });

  const template = () => ({
    name: 'Office rent',
    narration: 'Monthly rent',
    schedule: 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1',
    startDate: '2026-04-01',
    lines: [
      { accountId: kit.account('expense_rent').id, debit: inr(10_000) },
      { accountId: kit.account('bank').id, credit: inr(10_000) },
    ],
  });

  it('creates a template and posts due runs with catch-up and idempotency', async () => {
    const created = await kit.module.useCases.createRecurringJournal.execute(
      template(),
      kit.ownerContext(),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    // Start date is in the past: the first run is the next slot after today (1 May).
    expect(created.value).toMatchObject({
      nextRunAt: '2026-05-01',
      lastRunAt: null,
      isActive: true,
      schedule: 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1',
    });
    const nothing = unwrapOrThrow(
      await kit.module.useCases.runRecurringJournals.execute(
        { asOf: '2026-04-30' },
        kit.ownerContext(),
      ),
    );
    expect(nothing.posted).toHaveLength(0);
    const run = unwrapOrThrow(
      await kit.module.useCases.runRecurringJournals.execute(
        { asOf: '2026-07-15' },
        kit.ownerContext(),
      ),
    );
    expect(run.posted.map((j) => j.journalDate)).toEqual([
      '2026-05-01',
      '2026-06-01',
      '2026-07-01',
    ]);
    expect(run.posted[0]).toMatchObject({
      sourceType: 'recurring',
      sourceId: `${created.value.id}:2026-05-01`,
      narration: 'Monthly rent',
    });
    const again = unwrapOrThrow(
      await kit.module.useCases.runRecurringJournals.execute(
        { asOf: '2026-07-15' },
        kit.ownerContext(),
      ),
    );
    expect(again.posted).toHaveLength(0);
    const list = unwrapOrThrow(
      await kit.module.queries.listRecurringJournals.execute({}, kit.ownerContext()),
    );
    expect(list[0]).toMatchObject({ nextRunAt: '2026-08-01', lastRunAt: '2026-07-01' });
    const future = await kit.module.useCases.createRecurringJournal.execute(
      { ...template(), name: 'Future', startDate: '2026-05-10', schedule: 'FREQ=WEEKLY' },
      kit.ownerContext(),
    );
    expect(future.ok && future.value.nextRunAt).toBe('2026-05-10');
  });

  it('a locked period stops the run and is reported as skipped', async () => {
    unwrapOrThrow(
      await kit.module.useCases.createRecurringJournal.execute(template(), kit.ownerContext()),
    );
    const may = unwrapOrThrow(
      await kit.module.queries.ensurePeriod.execute({ date: '2026-05-01' }, kit.ownerContext()),
    );
    unwrapOrThrow(
      await kit.module.useCases.lockPeriod.execute({ periodId: may.period.id }, kit.ownerContext()),
    );
    const run = unwrapOrThrow(
      await kit.module.useCases.runRecurringJournals.execute(
        { asOf: '2026-06-15' },
        kit.ownerContext(),
      ),
    );
    expect(run.posted).toHaveLength(0);
    expect(run.skipped).toBe(1);
    expect(kit.logger.records.some((r) => r.message === 'recurring journal could not post')).toBe(
      true,
    );
  });

  it('validates schedule, accounts and balance', async () => {
    const badSchedule = await kit.module.useCases.createRecurringJournal.execute(
      { ...template(), schedule: 'FREQ=HOURLY' },
      kit.ownerContext(),
    );
    expect(!badSchedule.ok && badSchedule.error.code).toBe('ACCT_SCHEDULE_INVALID');
    const unbalanced = await kit.module.useCases.createRecurringJournal.execute(
      {
        ...template(),
        lines: [
          { accountId: kit.account('expense_rent').id, debit: inr(1) },
          { accountId: kit.account('bank').id, credit: inr(2) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!unbalanced.ok && unbalanced.error.code).toBe('ACCT_JOURNAL_UNBALANCED');
    const unknown = await kit.module.useCases.createRecurringJournal.execute(
      {
        ...template(),
        lines: [
          { accountId: '00000000-0000-4000-8000-00000000dead', debit: inr(1) },
          { accountId: kit.account('bank').id, credit: inr(1) },
        ],
      },
      kit.ownerContext(),
    );
    expect(!unknown.ok && unknown.error.code).toBe('ACCT_ACCOUNT_NOT_FOUND');
    const forbidden = await kit.module.useCases.createRecurringJournal.execute(
      template(),
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const anon = await kit.module.useCases.runRecurringJournals.execute({}, kit.anonymousContext());
    expect(!anon.ok && anon.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('Tally export', () => {
  it('produces well-formed vouchers XML for the posted journals of a range', async () => {
    const kit = createAccountingTestKit();
    await kit.seedChart();
    await kit.postSimple('2026-04-05', 'expense_rent', 'bank', 10_000, 'Rent & <utilities>');
    await kit.postSimple('2026-05-05', 'expense_rent', 'bank', 10_000);
    const exported = await kit.module.useCases.exportToTally.execute(
      { from: '2026-04-01', to: '2026-04-30' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.view']),
    );
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(exported.value).toMatchObject({
      format: 'tally-xml',
      mediaType: 'application/xml',
      journalCount: 1,
      fileName: 'pravah-journals-2026-04-01-to-2026-04-30.xml',
    });
    const xml = exported.value.content;
    expect(xml).toContain('<NARRATION>Rent &amp; &lt;utilities&gt;</NARRATION>');
    expect(xml).toContain('<DATE>20260405</DATE>');
    expect(xml).toContain(
      '<LEDGERNAME>Rent</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-10000.00</AMOUNT>',
    );
    expect(xml).toContain(
      '<LEDGERNAME>Bank Account</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>10000.00</AMOUNT>',
    );
    expect(isWellFormed(xml)).toBe(true);
    const forbidden = await kit.module.useCases.exportToTally.execute(
      { from: '2026-04-01', to: '2026-04-30' },
      kit.memberContext(TEST_ACCOUNTANT, ['ledger.post']),
    );
    expect(!forbidden.ok && forbidden.error.code).toBe('FORBIDDEN');
    const noAdapter = await kit.module.useCases.exportToTally.execute(
      { from: '2026-04-01', to: '2026-04-30', format: 'csv' as 'tally-xml' },
      kit.ownerContext(),
    );
    expect(!noAdapter.ok && noAdapter.error.code).toBe('VALIDATION_FAILED');
  });
});

/** A tiny well-formedness check: balanced, properly nested tags and no raw ampersands or angle brackets in text. */
function isWellFormed(xml: string): boolean {
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
  const stack: string[] = [];
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)([^<>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tag.exec(body)) !== null) {
    const [, closing, name, , selfClosing, text] = m;
    if (text !== undefined) {
      if (/[<>]/.test(text) || /&(?!(amp|lt|gt|quot|apos);)/.test(text)) return false;
      continue;
    }
    if (name === undefined) return false;
    if (selfClosing) continue;
    if (closing) {
      if (stack.pop() !== name) return false;
    } else {
      stack.push(name);
    }
  }
  return stack.length === 0;
}
