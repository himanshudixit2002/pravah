import {
  MAX_PAGE_SIZE,
  ok,
  type ActorContext,
  type AsyncResult,
  type PageRequest,
} from '@pravah/kernel';
import {
  AUDIT_CSV_COLUMNS,
  ExportAuditCsvInputSchema,
  type ExportAuditCsvInput,
  type ExportAuditCsvOutput,
} from '../contracts/export-audit-csv';
import { AUDIT_ACTIONS, AUDIT_SUBJECT_TYPES } from '../domain/actions';
import { type AuditEntry } from '../domain/audit-entry';
import { CsvBuilder, neutralizeFormula, type CsvField } from '../domain/csv';
import { type AuditEntryQuery, type AuditTrail } from '../domain/ports';
import { requireAuditView, toAuditFilter } from './filters';
import { parseInput } from './validation';

function text(value: string | null): CsvField {
  return value === null ? null : neutralizeFormula(value);
}

function json(value: unknown): CsvField {
  return value === null ? null : neutralizeFormula(JSON.stringify(value));
}

/** One CSV row per entry, in `AUDIT_CSV_COLUMNS` order. Exported for the mobile/web preview. */
export function auditEntryToCsvRow(entry: AuditEntry): readonly CsvField[] {
  return [
    entry.id,
    entry.occurredAt.toISOString(),
    entry.organizationId,
    entry.actorId,
    entry.actorType,
    text(entry.action),
    text(entry.subjectType),
    text(entry.subjectId),
    json(entry.before),
    json(entry.after),
    json(entry.diff),
    text(entry.ip),
    text(entry.device),
    text(entry.correlationId),
    entry.eventId,
  ];
}

/**
 * Streams the filtered log, page by page, into a CSV builder. Exporting the log is itself a
 * sensitive action, so the export is recorded in the same log.
 */
export class ExportAuditCsvUseCase {
  constructor(
    private readonly query: AuditEntryQuery,
    private readonly trail: AuditTrail,
  ) {}

  async execute(input: ExportAuditCsvInput, ctx: ActorContext): AsyncResult<ExportAuditCsvOutput> {
    const organization = requireAuditView(ctx);
    if (!organization.ok) return organization;
    const parsed = parseInput(ExportAuditCsvInputSchema, input);
    if (!parsed.ok) return parsed;
    const filter = toAuditFilter(parsed.value, 'organization', organization.value);
    if (!filter.ok) return filter;

    const { maxRows } = parsed.value;
    const csv = new CsvBuilder(AUDIT_CSV_COLUMNS);
    let rowCount = 0;
    let truncated = false;
    let cursor: string | null = null;
    do {
      const limit = Math.min(MAX_PAGE_SIZE, maxRows - rowCount);
      const page: PageRequest = cursor === null ? { limit } : { limit, cursor };
      const result = await this.query.list(filter.value, page);
      if (!result.ok) return result;
      for (const entry of result.value.items) {
        csv.appendRow(auditEntryToCsvRow(entry));
        rowCount += 1;
      }
      cursor = result.value.nextCursor;
      if (cursor !== null && rowCount >= maxRows) {
        truncated = true;
        break;
      }
    } while (cursor !== null);

    const generatedAt = ctx.clock.now();
    const recorded = await this.trail.record(
      {
        action: AUDIT_ACTIONS.exported,
        subjectType: AUDIT_SUBJECT_TYPES.auditLog,
        subjectId: organization.value,
        after: { rowCount, truncated, filter: parsed.value },
      },
      ctx,
    );
    if (!recorded.ok) return recorded;
    const day = generatedAt.toISOString().slice(0, 10);
    return ok({
      csv: csv.toString(),
      rowCount,
      truncated,
      generatedAt: generatedAt.toISOString(),
      fileName: `audit-log-${day}.csv`,
    });
  }
}
