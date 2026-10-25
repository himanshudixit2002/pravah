import { SequentialIdGenerator, asId } from '@pravah/kernel';
import { WELL_KNOWN, money } from '@pravah/testing';
import { describe, expect, it } from 'vitest';
import { isoDate } from './dates';
import { credit, debit } from './journal-line';
import {
  advanceRecurring,
  formatSchedule,
  nextOccurrence,
  parseSchedule,
  recurringRunSourceId,
  type RecurringJournal,
} from './recurring';

describe('recurring schedules', () => {
  it('parses the RRULE subset and rejects everything else', () => {
    expect(parseSchedule('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=1')).toEqual({
      ok: true,
      value: { frequency: 'MONTHLY', interval: 1, byMonthDay: 1 },
    });
    expect(parseSchedule('freq=weekly')).toEqual({
      ok: true,
      value: { frequency: 'WEEKLY', interval: 1, byMonthDay: null },
    });
    const bad = (s: string) => {
      const r = parseSchedule(s);
      return r.ok ? 'ok' : r.error.details;
    };
    expect(bad('')).toMatchObject({ field: 'FREQ' });
    expect(bad('FREQ=HOURLY')).toMatchObject({ field: 'FREQ' });
    expect(bad('FREQ=DAILY;INTERVAL=0')).toMatchObject({ field: 'INTERVAL' });
    expect(bad('FREQ=DAILY;INTERVAL=61')).toMatchObject({ field: 'INTERVAL' });
    expect(bad('FREQ=MONTHLY;BYMONTHDAY=32')).toMatchObject({ field: 'BYMONTHDAY' });
    expect(bad('FREQ=MONTHLY;COUNT=3')).toMatchObject({ field: 'COUNT' });
    expect(bad('FREQ=MONTHLY;INTERVAL')).toMatchObject({ schedule: 'FREQ=MONTHLY;INTERVAL' });
    expect(formatSchedule({ frequency: 'YEARLY', interval: 2, byMonthDay: 15 })).toBe(
      'FREQ=YEARLY;INTERVAL=2;BYMONTHDAY=15',
    );
    expect(formatSchedule({ frequency: 'DAILY', interval: 1, byMonthDay: null })).toBe(
      'FREQ=DAILY;INTERVAL=1',
    );
  });

  it('finds the next occurrence after a date, clamping month ends', () => {
    const monthly = { frequency: 'MONTHLY' as const, interval: 1, byMonthDay: 31 };
    expect(nextOccurrence(monthly, isoDate('2026-01-31'), isoDate('2026-01-31'))).toBe(
      '2026-02-28',
    );
    expect(nextOccurrence(monthly, isoDate('2026-01-31'), isoDate('2026-02-28'))).toBe(
      '2026-03-31',
    );
    expect(nextOccurrence(monthly, isoDate('2026-01-31'), isoDate('2025-12-01'))).toBe(
      '2026-01-31',
    );
    const weekly = { frequency: 'WEEKLY' as const, interval: 2, byMonthDay: null };
    expect(nextOccurrence(weekly, isoDate('2026-04-01'), isoDate('2026-04-20'))).toBe('2026-04-29');
    const daily = { frequency: 'DAILY' as const, interval: 3, byMonthDay: null };
    expect(nextOccurrence(daily, isoDate('2026-04-01'), isoDate('2026-04-04'))).toBe('2026-04-07');
    const yearly = { frequency: 'YEARLY' as const, interval: 1, byMonthDay: null };
    expect(nextOccurrence(yearly, isoDate('2024-02-29'), isoDate('2024-02-29'))).toBe('2025-02-28');
  });

  it('advances a template after a run and derives idempotent run ids', () => {
    const ids = new SequentialIdGenerator();
    const recurring: RecurringJournal = {
      id: ids.next<'RecurringJournalId'>(),
      organizationId: WELL_KNOWN.organizationA,
      name: 'Rent',
      template: {
        narration: 'Monthly rent',
        branchId: null,
        currency: 'INR',
        lines: [
          debit(asId<'AccountId'>('a'), money.inr(10000)),
          credit(asId<'AccountId'>('b'), money.inr(10000)),
        ],
      },
      schedule: { frequency: 'MONTHLY', interval: 1, byMonthDay: 1 },
      startDate: isoDate('2026-04-01'),
      nextRunAt: isoDate('2026-04-01'),
      lastRunAt: null,
      isActive: true,
      version: 1,
      createdAt: new Date('2026-03-01T00:00:00Z'),
      updatedAt: new Date('2026-03-01T00:00:00Z'),
    };
    const advanced = advanceRecurring(
      recurring,
      isoDate('2026-04-01'),
      new Date('2026-04-01T01:00:00Z'),
    );
    expect(advanced.nextRunAt).toBe('2026-05-01');
    expect(advanced.lastRunAt).toBe('2026-04-01');
    expect(advanced.version).toBe(2);
    expect(recurringRunSourceId(recurring.id, isoDate('2026-04-01'))).toBe(
      `${recurring.id}:2026-04-01`,
    );
  });
});
