import {
  CommonErrors,
  err,
  ok,
  type AsyncResult,
  type Clock,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type ReportExportId, type ReportScheduleId, type SavedFilterId } from '../../domain/ids';
import {
  type ReportExportRepository,
  type ReportScheduleRepository,
  type SavedFilterRepository,
  type WidgetLayoutRepository,
} from '../../domain/ports';
import { ReportExport } from '../../domain/report-export';
import { type SavedFilter } from '../../domain/saved-filter';
import { ReportSchedule } from '../../domain/schedule';
import { type DashboardLayout, type WidgetPlacement } from '../../domain/widget-layout';
import { key, type InMemoryReportingDatabase } from './database';

/** How long a worker holds a due schedule; a crashed worker's lease simply expires. */
export const SCHEDULE_LEASE_MS = 10 * 60_000;

export class InMemoryWidgetLayoutRepository implements WidgetLayoutRepository {
  constructor(
    private readonly db: InMemoryReportingDatabase,
    private readonly clock: Clock,
  ) {}

  find(userId: UserId, organizationId: OrganizationId): AsyncResult<DashboardLayout | null> {
    return Promise.resolve(ok(this.db.layouts.get(key(userId, organizationId)) ?? null));
  }

  save(
    userId: UserId,
    organizationId: OrganizationId,
    items: readonly WidgetPlacement[],
    expectedVersion: number,
  ): AsyncResult<DashboardLayout> {
    const k = key(userId, organizationId);
    const actual = this.db.layouts.get(k)?.version ?? 0;
    if (actual !== expectedVersion) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({ record: 'dashboard_layout', actual, expected: expectedVersion }),
        ),
      );
    }
    const saved = {
      userId,
      organizationId,
      items,
      version: actual + 1,
      updatedAt: this.clock.now(),
    };
    this.db.layouts.set(k, saved);
    return Promise.resolve(ok(saved));
  }

  remove(userId: UserId, organizationId: OrganizationId): AsyncResult<void> {
    this.db.layouts.delete(key(userId, organizationId));
    return Promise.resolve(ok());
  }
}

export class InMemorySavedFilterRepository implements SavedFilterRepository {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  list(
    organizationId: OrganizationId,
    userId: UserId,
    reportId: string | null,
  ): AsyncResult<readonly SavedFilter[]> {
    const found = [...this.db.filters.values()]
      .filter(
        (f) =>
          f.organizationId === organizationId &&
          f.userId === userId &&
          (reportId === null || f.reportId === reportId),
      )
      .sort((a, b) => a.reportId.localeCompare(b.reportId) || a.name.localeCompare(b.name));
    return Promise.resolve(ok(found));
  }

  find(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<SavedFilter | null> {
    const filter = this.db.filters.get(id);
    return Promise.resolve(ok(filter?.organizationId === organizationId ? filter : null));
  }

  create(filter: SavedFilter): AsyncResult<SavedFilter> {
    const taken = [...this.db.filters.values()].some(
      (f) =>
        f.organizationId === filter.organizationId &&
        f.userId === filter.userId &&
        f.reportId === filter.reportId &&
        f.name.toLowerCase() === filter.name.toLowerCase(),
    );
    if (taken)
      return Promise.resolve(
        err(CommonErrors.Conflict({ record: 'saved_report_filter', name: filter.name })),
      );
    this.db.filters.set(filter.id, filter);
    return Promise.resolve(ok(filter));
  }

  delete(organizationId: OrganizationId, id: SavedFilterId): AsyncResult<void> {
    if (this.db.filters.get(id)?.organizationId === organizationId) this.db.filters.delete(id);
    return Promise.resolve(ok());
  }
}

export class InMemoryReportScheduleRepository implements ReportScheduleRepository {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  create(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    this.db.schedules.set(schedule.props.id, { schedule, leaseUntil: null });
    return Promise.resolve(ok(schedule));
  }

  find(organizationId: OrganizationId, id: ReportScheduleId): AsyncResult<ReportSchedule | null> {
    const row = this.db.schedules.get(id);
    return Promise.resolve(
      ok(row?.schedule.props.organizationId === organizationId ? row.schedule : null),
    );
  }

  list(organizationId: OrganizationId): AsyncResult<readonly ReportSchedule[]> {
    const found = [...this.db.schedules.values()]
      .map((row) => row.schedule)
      .filter((s) => s.props.organizationId === organizationId)
      .sort(
        (a, b) => a.props.name.localeCompare(b.props.name) || a.props.id.localeCompare(b.props.id),
      );
    return Promise.resolve(ok(found));
  }

  save(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    const row = this.db.schedules.get(schedule.props.id);
    if (row === undefined)
      return Promise.resolve(err(CommonErrors.NotFound({ scheduleId: schedule.props.id })));
    if (row.schedule.props.version !== schedule.props.version) {
      return Promise.resolve(
        err(
          CommonErrors.Conflict({
            record: 'report_schedule',
            actual: row.schedule.props.version,
            expected: schedule.props.version,
          }),
        ),
      );
    }
    const saved = ReportSchedule.rehydrate({
      ...schedule.props,
      version: schedule.props.version + 1,
    });
    this.db.schedules.set(schedule.props.id, { ...row, schedule: saved });
    return Promise.resolve(ok(saved));
  }

  delete(organizationId: OrganizationId, id: ReportScheduleId): AsyncResult<void> {
    if (this.db.schedules.get(id)?.schedule.props.organizationId === organizationId)
      this.db.schedules.delete(id);
    return Promise.resolve(ok());
  }

  claimDue(now: Date, limit: number): AsyncResult<readonly ReportSchedule[]> {
    const due = [...this.db.schedules.values()]
      .filter(
        (row) =>
          row.schedule.isDue(now) &&
          (row.leaseUntil === null || row.leaseUntil.getTime() <= now.getTime()),
      )
      .sort((a, b) => a.schedule.props.nextRunAt.getTime() - b.schedule.props.nextRunAt.getTime())
      .slice(0, limit);
    const leaseUntil = new Date(now.getTime() + SCHEDULE_LEASE_MS);
    for (const row of due) this.db.schedules.set(row.schedule.props.id, { ...row, leaseUntil });
    return Promise.resolve(ok(due.map((row) => row.schedule)));
  }

  recordRun(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    const row = this.db.schedules.get(schedule.props.id);
    if (row === undefined)
      return Promise.resolve(err(CommonErrors.NotFound({ scheduleId: schedule.props.id })));
    const saved = ReportSchedule.rehydrate({
      ...schedule.props,
      version: row.schedule.props.version + 1,
    });
    this.db.schedules.set(schedule.props.id, { schedule: saved, leaseUntil: null });
    return Promise.resolve(ok(saved));
  }
}

export class InMemoryReportExportRepository implements ReportExportRepository {
  constructor(private readonly db: InMemoryReportingDatabase) {}

  create(job: ReportExport): AsyncResult<ReportExport> {
    this.db.exports.set(job.props.id, job);
    return Promise.resolve(ok(job));
  }

  find(organizationId: OrganizationId, id: ReportExportId): AsyncResult<ReportExport | null> {
    const job = this.db.exports.get(id);
    return Promise.resolve(ok(job?.props.organizationId === organizationId ? job : null));
  }

  list(organizationId: OrganizationId, limit: number): AsyncResult<readonly ReportExport[]> {
    const found = [...this.db.exports.values()]
      .filter((job) => job.props.organizationId === organizationId)
      .sort(
        (a, b) =>
          b.props.createdAt.getTime() - a.props.createdAt.getTime() ||
          b.props.id.localeCompare(a.props.id),
      )
      .slice(0, limit);
    return Promise.resolve(ok(found));
  }

  save(job: ReportExport): AsyncResult<ReportExport> {
    if (!this.db.exports.has(job.props.id)) {
      return Promise.resolve(err(CommonErrors.NotFound({ exportId: job.props.id })));
    }
    const saved = ReportExport.rehydrate(job.props);
    this.db.exports.set(job.props.id, saved);
    return Promise.resolve(ok(saved));
  }
}
