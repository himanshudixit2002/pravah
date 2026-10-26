import { asId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type ReportScheduleId } from './ids';
import { EXPORT_ERROR_MAX, ReportExport, exportStatusMachine } from './report-export';
import { validateFilterName } from './saved-filter';
import {
  MAX_RECIPIENTS,
  ReportSchedule,
  nextRunAt,
  normalizeRecipients,
  validateTiming,
  type ScheduleTiming,
} from './schedule';
import { ORG_A } from './testing/fixtures';

const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
const IST = 'Asia/Kolkata';
const daily: ScheduleTiming = {
  cadence: 'daily',
  hour: 8,
  minute: 0,
  dayOfWeek: null,
  dayOfMonth: null,
  timeZone: IST,
};
const iso = (date: Date) => date.toISOString();

describe('validateTiming', () => {
  it('accepts each cadence and clears the fields it does not use', () => {
    expect(validateTiming({ ...daily, dayOfWeek: 3, dayOfMonth: 4 })).toEqual({
      ok: true,
      value: daily,
    });
    expect(validateTiming({ ...daily, cadence: 'weekly', dayOfWeek: 1, dayOfMonth: 9 }).ok).toBe(
      true,
    );
    expect(validateTiming({ ...daily, cadence: 'monthly', dayOfMonth: 31 }).ok).toBe(true);
  });

  it.each([
    ['time', { hour: 24 }],
    ['time', { minute: 60 }],
    ['time', { hour: 7.5 }],
    ['time_zone', { timeZone: 'Nowhere/City' }],
    ['day_of_week', { cadence: 'weekly', dayOfWeek: 7 }],
    ['day_of_week', { cadence: 'weekly', dayOfWeek: null }],
    ['day_of_month', { cadence: 'monthly', dayOfMonth: 0 }],
  ] as const)('rejects a bad %s', (reason, patch) => {
    const result = validateTiming({ ...daily, ...patch });
    expect(!result.ok && result.error.details).toEqual({ reason });
  });
});

describe('nextRunAt', () => {
  it('runs daily at the local time', () => {
    expect(iso(nextRunAt(daily, new Date('2026-10-26T01:00:00Z')))).toBe(
      '2026-10-26T02:30:00.000Z',
    );
    expect(iso(nextRunAt(daily, new Date('2026-10-26T02:30:00Z')))).toBe(
      '2026-10-27T02:30:00.000Z',
    );
  });

  it('runs weekly on the chosen weekday', () => {
    const weekly = { ...daily, cadence: 'weekly' as const, hour: 9, dayOfWeek: 1 };
    expect(iso(nextRunAt(weekly, new Date('2026-10-26T04:00:00Z')))).toBe(
      '2026-11-02T03:30:00.000Z',
    );
    expect(iso(nextRunAt(weekly, new Date('2026-10-25T04:00:00Z')))).toBe(
      '2026-10-26T03:30:00.000Z',
    );
  });

  it('runs monthly, on the last day of shorter months', () => {
    const monthly = { ...daily, cadence: 'monthly' as const, hour: 7, dayOfMonth: 31 };
    expect(iso(nextRunAt(monthly, new Date('2026-11-01T00:00:00Z')))).toBe(
      '2026-11-30T01:30:00.000Z',
    );
    expect(iso(nextRunAt(monthly, new Date('2026-02-01T00:00:00Z')))).toBe(
      '2026-02-28T01:30:00.000Z',
    );
    expect(iso(nextRunAt(monthly, new Date('2026-12-31T02:00:00Z')))).toBe(
      '2027-01-31T01:30:00.000Z',
    );
  });
});

describe('recipients', () => {
  it('normalises, de-duplicates and bounds the list', () => {
    expect(normalizeRecipients(['CA@Example.com', 'ca@example.com', ' owner@shop.in '])).toEqual({
      ok: true,
      value: ['ca@example.com', 'owner@shop.in'],
    });
    expect(normalizeRecipients([]).ok).toBe(false);
    expect(normalizeRecipients(['not-an-email']).ok).toBe(false);
    const tooMany = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, i) => `u${i}@x.in`);
    expect(normalizeRecipients(tooMany).ok).toBe(false);
  });
});

describe('ReportSchedule', () => {
  const id = asId<'ReportScheduleId'>('11111111-0000-4000-8000-000000000001') as ReportScheduleId;
  const now = new Date('2026-10-26T01:00:00Z');
  const created = ReportSchedule.create({
    id,
    organizationId: ORG_A,
    reportId: 'sales.daily-summary',
    name: '  Daily sales ',
    params: { days: 1 },
    format: 'csv',
    timing: daily,
    recipients: ['ca@example.com'],
    createdBy: USER,
    now,
  });

  it('starts active with its first slot and a trimmed name', () => {
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.props).toMatchObject({
      name: 'Daily sales',
      isActive: true,
      version: 1,
      lastRunAt: null,
    });
    expect(iso(created.value.props.nextRunAt)).toBe('2026-10-26T02:30:00.000Z');
    expect(created.value.isDue(now)).toBe(false);
    expect(created.value.isDue(new Date('2026-10-26T02:30:00Z'))).toBe(true);
  });

  it('records runs and moves to the following slot', () => {
    if (!created.ok) return;
    const run = created.value.recordRun(
      new Date('2026-10-26T02:31:00Z'),
      'failed',
      'renderer exploded',
    );
    expect(run.props).toMatchObject({ lastStatus: 'failed', lastError: 'renderer exploded' });
    expect(iso(run.props.nextRunAt)).toBe('2026-10-27T02:30:00.000Z');
    expect(
      run.recordRun(new Date('2026-10-27T02:31:00Z'), 'succeeded', 'ignored').props.lastError,
    ).toBeNull();
  });

  it('pauses without moving and resumes from now', () => {
    if (!created.ok) return;
    const paused = created.value.setActive(false, new Date('2026-10-28T00:00:00Z'));
    expect(paused.isDue(new Date('2026-11-01T00:00:00Z'))).toBe(false);
    expect(paused.props.nextRunAt).toEqual(created.value.props.nextRunAt);
    const resumed = paused.setActive(true, new Date('2026-10-30T05:00:00Z'));
    expect(iso(resumed.props.nextRunAt)).toBe('2026-10-31T02:30:00.000Z');
  });

  it('rejects empty names, bad timings and bad recipients', () => {
    const base = {
      id,
      organizationId: ORG_A,
      reportId: 'r',
      params: {},
      format: 'csv' as const,
      createdBy: USER,
      now,
    };
    expect(
      ReportSchedule.create({ ...base, name: ' ', timing: daily, recipients: ['a@b.in'] }).ok,
    ).toBe(false);
    expect(
      ReportSchedule.create({
        ...base,
        name: 'x',
        timing: { ...daily, hour: 30 },
        recipients: ['a@b.in'],
      }).ok,
    ).toBe(false);
    expect(ReportSchedule.create({ ...base, name: 'x', timing: daily, recipients: [] }).ok).toBe(
      false,
    );
  });
});

describe('ReportExport', () => {
  const job = ReportExport.request({
    id: asId('22222222-0000-4000-8000-000000000001'),
    organizationId: ORG_A,
    reportId: 'sales.daily-summary',
    params: {},
    format: 'csv',
    requestedBy: USER,
    now: new Date('2026-10-26T00:00:00Z'),
  });

  it('moves pending → running → completed', () => {
    expect(job.props.status).toBe('pending');
    const running = job.start();
    expect(running.ok && running.value.props.status).toBe('running');
    if (!running.ok) return;
    const done = running.value.complete(
      asId('33333333-0000-4000-8000-000000000001'),
      12,
      new Date('2026-10-26T00:00:05Z'),
    );
    expect(done.ok && done.value.props).toMatchObject({ status: 'completed', rowCount: 12 });
    expect(done.ok && done.value.complete(asId('x'), 1, new Date()).ok).toBe(false);
  });

  it('fails with a bounded message and refuses illegal moves', () => {
    const failed = job.fail('x'.repeat(EXPORT_ERROR_MAX + 50), new Date('2026-10-26T00:00:01Z'));
    expect(failed.ok && failed.value.props.error?.length).toBe(EXPORT_ERROR_MAX);
    expect(job.complete(asId('f'), 1, new Date()).ok).toBe(false);
    expect(exportStatusMachine.isTerminal('completed')).toBe(true);
    expect(exportStatusMachine.canTransition('failed', 'start')).toBe(false);
  });
});

describe('validateFilterName', () => {
  it('trims and bounds the name', () => {
    expect(validateFilterName('  This month ')).toEqual({ ok: true, value: 'This month' });
    expect(validateFilterName('   ').ok).toBe(false);
    expect(validateFilterName('x'.repeat(81)).ok).toBe(false);
  });
});
