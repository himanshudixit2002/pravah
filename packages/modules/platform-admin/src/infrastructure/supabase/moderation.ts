import {
  ok,
  pageFromRows,
  type AsyncResult,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import {
  type ModerationCase,
  type ModerationDecision,
  type ModerationFilter,
  type NewReport,
} from '../../domain/moderation';
import {
  type AdminWriteMeta,
  type ModerationCaseRepository,
  type ModerationDecisionResult,
} from '../../domain/ports';
import {
  asPlatformAdminClientLike,
  decodeKeyset,
  encodeKeyset,
  exactlyOne,
  many,
  type PlatformAdminClient,
  type PlatformAdminClientLike,
} from './client';
import { CaseRowSchema, DecidedCaseRowSchema, toModerationCase } from './rows';

/**
 * Moderation cases over `admin_report_content` (any signed-in user, rate limited in SQL),
 * `admin_list_moderation_cases`, `admin_list_my_reports` and `admin_decide_moderation`.
 */
export class SupabaseModerationCaseRepository implements ModerationCaseRepository {
  private readonly client: PlatformAdminClientLike;

  constructor(client: PlatformAdminClient) {
    this.client = asPlatformAdminClientLike(client);
  }

  async fileReport(report: NewReport): AsyncResult<ModerationCase> {
    const row = await exactlyOne(
      this.client.rpc('admin_report_content', {
        p_subject_type: report.subjectType,
        p_subject_id: report.subjectId,
        p_organization_id: report.organizationId,
        p_reason: report.reason,
        p_details: report.details,
      }),
      CaseRowSchema,
      'admin_report_content',
    );
    return row.ok ? ok(toModerationCase(row.value)) : row;
  }

  async findById(id: string): AsyncResult<ModerationCase | null> {
    const rows = await many(
      this.client.rpc('admin_list_moderation_cases', { p_status: null, p_id: id, p_limit: 1 }),
      CaseRowSchema,
    );
    if (!rows.ok) return rows;
    const [row] = rows.value;
    return ok(row === undefined ? null : toModerationCase(row));
  }

  async list(filter: ModerationFilter, page: PageRequest): AsyncResult<Page<ModerationCase>> {
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_moderation_cases', {
        p_status: filter.status ?? 'open',
        p_subject_type: filter.subjectType ?? null,
        p_organization_id: filter.organizationId ?? null,
        p_id: null,
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      CaseRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toModerationCase), page.limit, (c) =>
        encodeKeyset(null, c.createdAt, c.id),
      ),
    );
  }

  async listByReporter(
    _reporterUserId: UserId,
    page: PageRequest,
  ): AsyncResult<Page<ModerationCase>> {
    // The function reads the reporter from the session (auth.uid()); RLS keeps it to their rows.
    const cursor = decodeKeyset(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await many(
      this.client.rpc('admin_list_my_reports', {
        p_cursor_at: cursor.value?.at ?? null,
        p_cursor_id: cursor.value?.id ?? null,
        p_limit: page.limit + 1,
      }),
      CaseRowSchema,
    );
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value.map(toModerationCase), page.limit, (c) =>
        encodeKeyset(null, c.createdAt, c.id),
      ),
    );
  }

  async decide(
    decided: ModerationCase,
    decision: ModerationDecision,
    meta: AdminWriteMeta,
  ): AsyncResult<ModerationDecisionResult> {
    const row = await exactlyOne(
      this.client.rpc('admin_decide_moderation', {
        p_case_id: decided.id,
        p_outcome: decision.outcome,
        p_action: decision.action,
        p_note: decision.note,
        p_correlation_id: meta.correlationId,
      }),
      DecidedCaseRowSchema,
      'admin_decide_moderation',
    );
    if (!row.ok) return row;
    return ok({ decided: toModerationCase(row.value), closedReports: row.value.closed_reports });
  }
}
