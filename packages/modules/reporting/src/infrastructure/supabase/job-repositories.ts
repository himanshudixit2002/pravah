import { type AsyncResult, type OrganizationId, ok } from '@pravah/kernel';
import { type ReportExportId, type ReportScheduleId } from '../../domain/ids';
import { type ReportExportRepository, type ReportScheduleRepository } from '../../domain/ports';
import { type ReportExport } from '../../domain/report-export';
import { type ReportSchedule } from '../../domain/schedule';
import { many, one, run, type SupabaseClientLike } from './client';
import { toExport, toSchedule } from './mappers';
import { conflictIfMissing } from './repositories';
import { ExportRowSchema, ScheduleRowSchema } from './rows';

export const CLAIM_DUE_SCHEDULES_RPC = 'reporting_claim_due_schedules';

function scheduleColumns(schedule: ReportSchedule): Record<string, unknown> {
  const p = schedule.props;
  return {
    report_id: p.reportId,
    name: p.name,
    params: p.params,
    format: p.format,
    cadence: p.timing.cadence,
    hour: p.timing.hour,
    minute: p.timing.minute,
    day_of_week: p.timing.dayOfWeek,
    day_of_month: p.timing.dayOfMonth,
    time_zone: p.timing.timeZone,
    recipients: [...p.recipients],
    next_run_at: p.nextRunAt.toISOString(),
    last_run_at: p.lastRunAt?.toISOString() ?? null,
    last_status: p.lastStatus,
    last_error: p.lastError,
    is_active: p.isActive,
  };
}

/** `report_schedules`: members under RLS (report.export); the job leases through the claim function. */
export class SupabaseReportScheduleRepository implements ReportScheduleRepository {
  constructor(private readonly client: SupabaseClientLike) {}

  async create(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    const row = conflictIfMissing(
      await one(
        this.client
          .from('report_schedules')
          .insert({
            ...scheduleColumns(schedule),
            id: schedule.props.id,
            organization_id: schedule.props.organizationId,
            created_by: schedule.props.createdBy,
          })
          .select('*')
          .maybeSingle(),
        ScheduleRowSchema,
      ),
      'report_schedule',
    );
    return row.ok ? ok(toSchedule(row.value)) : row;
  }

  async find(
    organizationId: OrganizationId,
    id: ReportScheduleId,
  ): AsyncResult<ReportSchedule | null> {
    const row = await one(
      this.client
        .from('report_schedules')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ScheduleRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toSchedule(row.value)) : row;
  }

  async list(organizationId: OrganizationId): AsyncResult<readonly ReportSchedule[]> {
    const rows = await many(
      this.client
        .from('report_schedules')
        .select('*')
        .eq('organization_id', organizationId)
        .order('name', { ascending: true })
        .order('id', { ascending: true }),
      ScheduleRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toSchedule)) : rows;
  }

  async save(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    const row = conflictIfMissing(
      await one(
        this.client
          .from('report_schedules')
          .update(scheduleColumns(schedule))
          .eq('id', schedule.props.id)
          .eq('version', schedule.props.version)
          .select('*')
          .maybeSingle(),
        ScheduleRowSchema,
      ),
      'report_schedule',
    );
    return row.ok ? ok(toSchedule(row.value)) : row;
  }

  async delete(organizationId: OrganizationId, id: ReportScheduleId): AsyncResult<void> {
    const done = await run(
      this.client
        .from('report_schedules')
        .delete()
        .eq('id', id)
        .eq('organization_id', organizationId),
    );
    return done.ok ? ok() : done;
  }

  async claimDue(now: Date, limit: number): AsyncResult<readonly ReportSchedule[]> {
    const rows = await many(
      this.client.rpc(CLAIM_DUE_SCHEDULES_RPC, { p_now: now.toISOString(), p_limit: limit }),
      ScheduleRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      rows.value
        .map(toSchedule)
        .sort(
          (a, b) =>
            a.props.nextRunAt.getTime() - b.props.nextRunAt.getTime() ||
            a.props.id.localeCompare(b.props.id),
        ),
    );
  }

  async recordRun(schedule: ReportSchedule): AsyncResult<ReportSchedule> {
    const row = conflictIfMissing(
      await one(
        this.client
          .from('report_schedules')
          .update({ ...scheduleColumns(schedule), lease_until: null })
          .eq('id', schedule.props.id)
          .select('*')
          .maybeSingle(),
        ScheduleRowSchema,
      ),
      'report_schedule',
    );
    return row.ok ? ok(toSchedule(row.value)) : row;
  }
}

/** `report_exports` under RLS: exporters read, the requester writes their own job. */
export class SupabaseReportExportRepository implements ReportExportRepository {
  constructor(private readonly client: SupabaseClientLike) {}

  async create(job: ReportExport): AsyncResult<ReportExport> {
    const p = job.props;
    const row = conflictIfMissing(
      await one(
        this.client
          .from('report_exports')
          .insert({
            id: p.id,
            organization_id: p.organizationId,
            report_id: p.reportId,
            params: p.params,
            format: p.format,
            status: p.status,
            requested_by: p.requestedBy,
          })
          .select('*')
          .maybeSingle(),
        ExportRowSchema,
      ),
      'report_export',
    );
    return row.ok ? ok(toExport(row.value)) : row;
  }

  async find(organizationId: OrganizationId, id: ReportExportId): AsyncResult<ReportExport | null> {
    const row = await one(
      this.client
        .from('report_exports')
        .select('*')
        .eq('id', id)
        .eq('organization_id', organizationId)
        .maybeSingle(),
      ExportRowSchema,
    );
    return row.ok ? ok(row.value === null ? null : toExport(row.value)) : row;
  }

  async list(organizationId: OrganizationId, limit: number): AsyncResult<readonly ReportExport[]> {
    const rows = await many(
      this.client
        .from('report_exports')
        .select('*')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit),
      ExportRowSchema,
    );
    return rows.ok ? ok(rows.value.map(toExport)) : rows;
  }

  async save(job: ReportExport): AsyncResult<ReportExport> {
    const p = job.props;
    const row = conflictIfMissing(
      await one(
        this.client
          .from('report_exports')
          .update({
            status: p.status,
            file_id: p.fileId,
            row_count: p.rowCount,
            error: p.error,
            completed_at: p.completedAt?.toISOString() ?? null,
          })
          .eq('id', p.id)
          .select('*')
          .maybeSingle(),
        ExportRowSchema,
      ),
      'report_export',
    );
    return row.ok ? ok(toExport(row.value)) : row;
  }
}
