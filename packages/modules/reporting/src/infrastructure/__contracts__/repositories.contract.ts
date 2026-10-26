import { asId } from '@pravah/kernel';
import { expect, it } from 'vitest';
import {
  type ReportExportRepository,
  type ReportScheduleRepository,
  type SavedFilterRepository,
  type WidgetLayoutRepository,
} from '../../domain/ports';
import { ReportExport } from '../../domain/report-export';
import { ReportSchedule } from '../../domain/schedule';
import { DEFAULT_LAYOUT } from '../../domain/widget-layout';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const OTHER = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const USER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
const NOW = new Date('2026-10-26T06:30:00.000Z');

export function widgetLayoutRepositoryContract(
  factory: () => WidgetLayoutRepository | Promise<WidgetLayoutRepository>,
): void {
  it('creates at version 0, updates under the expected version and removes', async () => {
    const repo = await factory();
    expect(await repo.find(USER, ORG)).toEqual({ ok: true, value: null });
    const created = await repo.save(USER, ORG, DEFAULT_LAYOUT, 0);
    expect(created.ok && created.value.version).toBe(1);
    const stale = await repo.save(USER, ORG, DEFAULT_LAYOUT, 0);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const updated = await repo.save(USER, ORG, DEFAULT_LAYOUT.slice(0, 2), 1);
    expect(updated.ok && updated.value).toMatchObject({ version: 2 });
    expect((await repo.remove(USER, ORG)).ok).toBe(true);
    expect(await repo.find(USER, ORG)).toEqual({ ok: true, value: null });
  });
}

export function savedFilterRepositoryContract(
  factory: () => SavedFilterRepository | Promise<SavedFilterRepository>,
): void {
  it('keeps one name per user and report, scoped to the organization', async () => {
    const repo = await factory();
    const filter = {
      id: asId<'SavedFilterId'>('33333333-0000-4000-8000-000000000001'),
      organizationId: ORG,
      userId: USER,
      reportId: 'sales.daily-summary',
      name: 'October',
      params: { from: '2026-10-01' },
      createdAt: NOW,
    };
    expect((await repo.create(filter)).ok).toBe(true);
    const duplicate = await repo.create({
      ...filter,
      id: asId('33333333-0000-4000-8000-000000000002'),
    });
    expect(!duplicate.ok && duplicate.error.code).toBe('CONFLICT');
    expect(await repo.find(OTHER, filter.id)).toEqual({ ok: true, value: null });
    const listed = await repo.list(ORG, USER, 'sales.daily-summary');
    expect(listed.ok && listed.value.map((f) => f.name)).toEqual(['October']);
    expect((await repo.delete(ORG, filter.id)).ok).toBe(true);
    expect(await repo.find(ORG, filter.id)).toEqual({ ok: true, value: null });
  });
}

function aSchedule(): ReportSchedule {
  const created = ReportSchedule.create({
    id: asId('44444444-0000-4000-8000-000000000001'),
    organizationId: ORG,
    reportId: 'sales.daily-summary',
    name: 'Daily',
    params: {},
    format: 'csv',
    timing: {
      cadence: 'daily',
      hour: 8,
      minute: 0,
      dayOfWeek: null,
      dayOfMonth: null,
      timeZone: 'Asia/Kolkata',
    },
    recipients: ['ca@example.com'],
    createdBy: USER,
    now: NOW,
  });
  if (!created.ok) throw new Error(created.error.code);
  return created.value;
}

export function reportScheduleRepositoryContract(
  factory: () => ReportScheduleRepository | Promise<ReportScheduleRepository>,
): void {
  it('saves under optimistic concurrency and leases due schedules once', async () => {
    const repo = await factory();
    const created = await repo.create(aSchedule());
    if (!created.ok) throw new Error(created.error.code);
    const paused = await repo.save(created.value.setActive(false, NOW));
    expect(paused.ok && paused.value.props).toMatchObject({ isActive: false, version: 2 });
    const stale = await repo.save(created.value);
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    if (!paused.ok) return;
    const resumed = await repo.save(paused.value.setActive(true, NOW));
    expect(resumed.ok).toBe(true);
    const due = new Date('2026-10-27T03:00:00.000Z');
    const claimed = await repo.claimDue(due, 10);
    expect(claimed.ok && claimed.value.map((s) => s.props.id)).toEqual([created.value.props.id]);
    expect(await repo.claimDue(due, 10)).toEqual({ ok: true, value: [] });
    if (!claimed.ok || claimed.value[0] === undefined) return;
    const recorded = await repo.recordRun(claimed.value[0].recordRun(due, 'succeeded', null));
    expect(recorded.ok && recorded.value.props.lastStatus).toBe('succeeded');
    expect(await repo.find(OTHER, created.value.props.id)).toEqual({ ok: true, value: null });
    expect((await repo.delete(ORG, created.value.props.id)).ok).toBe(true);
    const listed = await repo.list(ORG);
    expect(listed.ok && listed.value).toEqual([]);
  });
}

export function reportExportRepositoryContract(
  factory: () => ReportExportRepository | Promise<ReportExportRepository>,
): void {
  it('records jobs newest first and saves their progress', async () => {
    const repo = await factory();
    const job = ReportExport.request({
      id: asId('55555555-0000-4000-8000-000000000001'),
      organizationId: ORG,
      reportId: 'sales.daily-summary',
      params: {},
      format: 'csv',
      requestedBy: USER,
      now: NOW,
    });
    expect((await repo.create(job)).ok).toBe(true);
    const started = job.start();
    if (!started.ok) throw new Error(started.error.code);
    const saved = await repo.save(started.value);
    expect(saved.ok && saved.value.props.status).toBe('running');
    const listed = await repo.list(ORG, 5);
    expect(listed.ok && listed.value.map((j) => j.props.status)).toEqual(['running']);
    expect(await repo.find(OTHER, job.props.id)).toEqual({ ok: true, value: null });
  });
}
