import { type DomainError, type OrganizationId, type Result, type UserId } from '@pravah/kernel';
import { type FileId, type ReportExportId } from './ids';
import { type ReportFormat } from './schedule';
import { defineStateMachine } from './state-machine';

export const EXPORT_STATUSES = ['pending', 'running', 'completed', 'failed'] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];
export type ExportEvent = 'start' | 'complete' | 'fail';

/** pending → running → completed | failed; a pending job may also fail before it starts. */
export const exportStatusMachine = defineStateMachine<ExportStatus, ExportEvent>({
  pending: { start: 'running', fail: 'failed' },
  running: { complete: 'completed', fail: 'failed' },
  completed: {},
  failed: {},
});

/** Longest error text kept on a failed export; the full cause goes to the logs. */
export const EXPORT_ERROR_MAX = 500;

export interface ReportExportProps {
  readonly id: ReportExportId;
  readonly organizationId: OrganizationId;
  readonly reportId: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly format: ReportFormat;
  readonly status: ExportStatus;
  readonly fileId: FileId | null;
  readonly rowCount: number | null;
  readonly error: string | null;
  readonly requestedBy: UserId;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}

/** One export job row: the report, its parameters, the format, and the file it produced. */
export class ReportExport {
  private constructor(readonly props: ReportExportProps) {}

  static request(input: {
    readonly id: ReportExportId;
    readonly organizationId: OrganizationId;
    readonly reportId: string;
    readonly params: Readonly<Record<string, unknown>>;
    readonly format: ReportFormat;
    readonly requestedBy: UserId;
    readonly now: Date;
  }): ReportExport {
    return new ReportExport({
      id: input.id,
      organizationId: input.organizationId,
      reportId: input.reportId,
      params: input.params,
      format: input.format,
      status: 'pending',
      fileId: null,
      rowCount: null,
      error: null,
      requestedBy: input.requestedBy,
      createdAt: input.now,
      completedAt: null,
    });
  }

  static rehydrate(props: ReportExportProps): ReportExport {
    return new ReportExport(props);
  }

  private move(
    event: ExportEvent,
    patch: Partial<ReportExportProps>,
  ): Result<ReportExport, DomainError> {
    const next = exportStatusMachine.transition(this.props.status, event);
    if (!next.ok) return next;
    return { ok: true, value: new ReportExport({ ...this.props, ...patch, status: next.value }) };
  }

  start(): Result<ReportExport, DomainError> {
    return this.move('start', {});
  }

  complete(fileId: FileId, rowCount: number, now: Date): Result<ReportExport, DomainError> {
    return this.move('complete', { fileId, rowCount, completedAt: now, error: null });
  }

  fail(error: string, now: Date): Result<ReportExport, DomainError> {
    return this.move('fail', { error: error.slice(0, EXPORT_ERROR_MAX), completedAt: now });
  }
}
