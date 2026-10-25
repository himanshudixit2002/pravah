import fc from 'fast-check';
import { Money, SequentialIdGenerator, asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { isoDate } from './dates';
import { type AccountId } from './ids';
import { JOURNAL_SOURCE_TYPES, Journal, type NewJournalInput } from './journal';
import {
  compactLines,
  credit,
  debit,
  isBalanced,
  mirrorLine,
  validateJournalLines,
  type JournalLineInput,
} from './journal-line';
import { JOURNAL_STATUSES, canTransitionJournal, transitionJournal } from './journal-status';

const ids = new SequentialIdGenerator();
const A = asId<'AccountId'>('00000000-0000-4000-8000-00000000000a') as AccountId;
const B = asId<'AccountId'>('00000000-0000-4000-8000-00000000000b') as AccountId;
const C = asId<'AccountId'>('00000000-0000-4000-8000-00000000000c') as AccountId;
const NOW = new Date('2026-04-01T09:00:00.000Z');

function draft(lines: readonly JournalLineInput[], patch: Partial<NewJournalInput> = {}): Journal {
  const r = Journal.create({
    id: ids.next<'JournalId'>(),
    organizationId: WELL_KNOWN.organizationA,
    journalDate: isoDate('2026-04-10'),
    narration: 'Test journal',
    lines,
    createdAt: NOW,
    createdBy: WELL_KNOWN.ownerA,
    ...patch,
  });
  if (!r.ok) throw new Error(r.error.toString());
  return r.value;
}

describe('journal lines', () => {
  it('numbers lines, zero-fills the other side and checks balance', () => {
    const r = validateJournalLines([debit(A, money.inr(100)), credit(B, money.inr(100))], 'INR');
    expect(r.ok && r.value.map((l) => [l.lineNo, l.debit.amount, l.credit.amount])).toEqual([
      [1, 10000n, 0n],
      [2, 0n, 10000n],
    ]);
    expect(r.ok && isBalanced(r.value, 'INR')).toBe(true);
  });

  it('rejects too few lines, invalid sides, negative amounts, bad tax rates and mixed currencies', () => {
    const code = (lines: JournalLineInput[]) => {
      const r = validateJournalLines(lines, 'INR');
      return r.ok ? 'ok' : r.error.code;
    };
    expect(code([debit(A, money.inr(1))])).toBe('ACCT_JOURNAL_TOO_FEW_LINES');
    expect(
      code([{ accountId: A, debit: money.inr(1), credit: money.inr(1) }, credit(B, money.inr(1))]),
    ).toBe('ACCT_JOURNAL_LINE_INVALID');
    expect(code([{ accountId: A }, credit(B, money.inr(1))])).toBe('ACCT_JOURNAL_LINE_INVALID');
    expect(code([debit(A, money.inr(-1)), credit(B, money.inr(-1))])).toBe(
      'ACCT_JOURNAL_LINE_INVALID',
    );
    expect(code([debit(A, money.inr(1)), credit(B, money.inr(-1))])).toBe(
      'ACCT_JOURNAL_LINE_INVALID',
    );
    expect(
      code([debit(A, money.inr(1), { taxRateBasisPoints: -1n }), credit(B, money.inr(1))]),
    ).toBe('ACCT_JOURNAL_LINE_INVALID');
    expect(code([debit(A, Money.of(100, 'USD')), credit(B, money.inr(1))])).toBe(
      'ACCT_CURRENCY_MISMATCH',
    );
    expect(code([debit(A, money.inr(1)), credit(B, money.inr(2))])).toBe('ACCT_JOURNAL_UNBALANCED');
  });

  it('compacts zero lines and flips negative amounts', () => {
    const lines = compactLines([
      debit(A, money.inr(0)),
      credit(B, money.inr(-5)),
      debit(C, money.inr(-5)),
      { accountId: A },
    ]);
    expect(lines).toEqual([
      { accountId: B, debit: money.inr(5), credit: null },
      { accountId: C, debit: null, credit: money.inr(5) },
    ]);
    const mirrored = validateJournalLines(lines, 'INR');
    expect(mirrored.ok && mirrored.value.map(mirrorLine).map((l) => l.credit.amount)).toEqual([
      500n,
      0n,
    ]);
  });

  it('property: random balanced journals validate, and changing any single line breaks the balance', () => {
    const amounts = fc.array(fc.bigInt({ min: 1n, max: 10_000_000n }), {
      minLength: 1,
      maxLength: 12,
    });
    fc.assert(
      fc.property(
        amounts,
        amounts,
        fc.nat(),
        fc.bigInt({ min: 1n, max: 1_000n }),
        (debits, credits, pick, delta) => {
          const totalD = debits.reduce((a, b) => a + b, 0n);
          const totalC = credits.reduce((a, b) => a + b, 0n);
          // Balance the two sides with one extra line on the smaller side.
          const lines: JournalLineInput[] = [
            ...debits.map((d) => debit(A, Money.of(d, 'INR'))),
            ...credits.map((c) => credit(B, Money.of(c, 'INR'))),
          ];
          if (totalD > totalC) lines.push(credit(C, Money.of(totalD - totalC, 'INR')));
          else if (totalC > totalD) lines.push(debit(C, Money.of(totalC - totalD, 'INR')));
          const valid = validateJournalLines(lines, 'INR');
          expect(valid.ok).toBe(true);
          const index = pick % lines.length;
          const target = lines[index];
          if (!target) return;
          const mutated = lines.map((line, i) =>
            i === index
              ? target.debit
                ? { ...line, debit: target.debit.add(Money.of(delta, 'INR')) }
                : {
                    ...line,
                    credit: (target.credit ?? Money.zero('INR')).add(Money.of(delta, 'INR')),
                  }
              : line,
          );
          const broken = validateJournalLines(mutated, 'INR');
          expect(!broken.ok && broken.error.code).toBe('ACCT_JOURNAL_UNBALANCED');
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('journal status machine', () => {
  it('declares every transition explicitly', () => {
    expect(JOURNAL_STATUSES).toEqual(['draft', 'pending_approval', 'posted', 'reversed']);
    expect(canTransitionJournal('draft', 'submit')).toBe(true);
    expect(canTransitionJournal('draft', 'approve')).toBe(false);
    expect(canTransitionJournal('reversed', 'reverse')).toBe(false);
    expect(transitionJournal('pending_approval', 'reject')).toEqual({ ok: true, value: 'draft' });
    const bad = transitionJournal('posted', 'post');
    expect(!bad.ok && bad.error.code).toBe('INVALID_STATE_TRANSITION');
  });
});

describe('Journal aggregate', () => {
  it('creates a draft with totals and rejects a blank narration', () => {
    const j = draft([
      debit(A, money.inr(118)),
      credit(B, money.inr(100)),
      credit(C, money.inr(18)),
    ]);
    expect(j.status).toBe('draft');
    expect(j.totalDebit().equals(money.inr(118))).toBe(true);
    expect(j.totalCredit().equals(money.inr(118))).toBe(true);
    expect(j.isPosted()).toBe(false);
    expect(j.currency).toBe('INR');
    expect(j.sourceType).toBeNull();
    expect(j.sourceId).toBeNull();
    const blank = Journal.create({
      id: ids.next<'JournalId'>(),
      organizationId: WELL_KNOWN.organizationA,
      journalDate: isoDate('2026-04-10'),
      narration: '   ',
      lines: [debit(A, money.inr(1)), credit(B, money.inr(1))],
      createdAt: NOW,
    });
    expect(!blank.ok && blank.error.code).toBe('ACCT_JOURNAL_LINE_INVALID');
    const unbalanced = Journal.create({
      id: ids.next<'JournalId'>(),
      organizationId: WELL_KNOWN.organizationA,
      journalDate: isoDate('2026-04-10'),
      narration: 'x',
      lines: [debit(A, money.inr(1)), credit(B, money.inr(2))],
      createdAt: NOW,
    });
    expect(unbalanced.ok).toBe(false);
  });

  it('walks draft -> pending -> posted and rejects out-of-order moves', () => {
    const j = draft([debit(A, money.inr(10)), credit(B, money.inr(10))]);
    expect(j.submitForApproval(NOW).ok).toBe(true);
    expect(j.status).toBe('pending_approval');
    expect(j.version).toBe(2);
    expect(j.reject(NOW).ok).toBe(true);
    expect(j.status).toBe('draft');
    expect(j.submitForApproval(NOW).ok).toBe(true);
    const posted = j.post({
      number: 'JV/2026-27/0001',
      periodId: ids.next<'PeriodId'>(),
      at: NOW,
      by: WELL_KNOWN.ownerA,
    });
    expect(posted.ok).toBe(true);
    expect(j.status).toBe('posted');
    expect(j.number).toBe('JV/2026-27/0001');
    expect(j.isPosted()).toBe(true);
    expect(j.submitForApproval(NOW).ok).toBe(false);
    expect(j.post({ number: 'x', periodId: ids.next<'PeriodId'>(), at: NOW, by: null }).ok).toBe(
      false,
    );
    expect(j.snapshot().postedBy).toBe(WELL_KNOWN.ownerA);
  });

  it('reversal is the exact mirror and happens once', () => {
    const j = draft(
      [debit(A, money.inr(118)), credit(B, money.inr(100)), credit(C, money.inr(18))],
      {
        sourceType: 'invoice',
        sourceId: 'inv-1',
      },
    );
    const notPosted = j.reversal({
      id: ids.next<'JournalId'>(),
      journalDate: isoDate('2026-04-11'),
      reason: 'r',
      createdBy: null,
      createdAt: NOW,
    });
    expect(!notPosted.ok && notPosted.error.code).toBe('ACCT_JOURNAL_IMMUTABLE');
    j.post({ number: 'JV/2026-27/0007', periodId: ids.next<'PeriodId'>(), at: NOW, by: null });
    const reversalId = ids.next<'JournalId'>();
    const reversal = j.reversal({
      id: reversalId,
      journalDate: isoDate('2026-04-11'),
      reason: 'voided',
      createdBy: WELL_KNOWN.ownerA,
      createdAt: NOW,
    });
    expect(reversal.ok).toBe(true);
    if (!reversal.ok) return;
    const r = reversal.value;
    expect(r.status).toBe('draft');
    expect(r.journalDate).toBe('2026-04-11');
    expect(r.sourceType).toBe(JOURNAL_SOURCE_TYPES.reversal);
    expect(r.sourceId).toBe(j.id);
    expect(r.snapshot().reversesJournalId).toBe(j.id);
    expect(r.snapshot().narration).toBe('Reversal of JV/2026-27/0007: voided');
    expect(r.lines.map((l) => [l.accountId, l.debit.amount, l.credit.amount])).toEqual([
      [A, 0n, 11800n],
      [B, 10000n, 0n],
      [C, 1800n, 0n],
    ]);
    expect(j.markReversed(reversalId, NOW).ok).toBe(true);
    expect(j.status).toBe('reversed');
    expect(j.snapshot().reversedByJournalId).toBe(reversalId);
    const again = j.reversal({
      id: ids.next<'JournalId'>(),
      journalDate: isoDate('2026-04-12'),
      reason: 'x',
      createdBy: null,
      createdAt: NOW,
    });
    expect(!again.ok && again.error.code).toBe('ACCT_JOURNAL_ALREADY_REVERSED');
    expect(j.markReversed(ids.next<'JournalId'>(), NOW).ok).toBe(false);
  });

  it('rehydrates a snapshot unchanged', () => {
    const j = draft([debit(A, money.inr(10)), credit(B, money.inr(10))]);
    const copy = Journal.rehydrate(j.snapshot());
    expect(copy.snapshot()).toEqual(j.snapshot());
    expect(copy.id).toBe(j.id);
    expect(copy.organizationId).toBe(WELL_KNOWN.organizationA);
    expect(copy.journalDate).toBe('2026-04-10');
  });
});
