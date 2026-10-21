import {
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { type AuditEntry, type AuditEntryId } from '../domain/audit-entry';
import { type AuditEntryQuery, type AuditFilter } from '../domain/ports';
import { decodeKeysetCursor, encodeKeysetCursor } from './keyset-cursor';
import { AuditEntryRowSchema, auditEntryFromRow, parseRows } from './rows';
import { type RpcClient } from './rpc-client';
import { mapRpcError } from './supabase-errors';

export const AUDIT_LIST_RPC = 'audit_list_entries';

/**
 * Reads through `audit_list_entries` (security invoker, so RLS applies on top of the function's
 * own permission checks). Keyset pagination on (occurred_at desc, id desc).
 */
export class SupabaseAuditEntryQuery implements AuditEntryQuery {
  constructor(private readonly rpc: RpcClient) {}

  async list(filter: AuditFilter, page: PageRequest): AsyncResult<Page<AuditEntry>> {
    const cursor = decodeKeysetCursor(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await this.fetch(filter, {
      p_id: null,
      p_cursor_occurred_at: cursor.value?.at.toISOString() ?? null,
      p_cursor_id: cursor.value?.id ?? null,
      p_limit: page.limit + 1,
    });
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value, page.limit, (row) =>
        encodeKeysetCursor({ at: row.occurredAt, id: row.id }),
      ),
    );
  }

  async findById(
    id: AuditEntryId,
    filter: Pick<AuditFilter, 'scope' | 'organizationId'>,
  ): AsyncResult<AuditEntry | null> {
    const rows = await this.fetch(filter, {
      p_id: id,
      p_cursor_occurred_at: null,
      p_cursor_id: null,
      p_limit: 1,
    });
    if (!rows.ok) return rows;
    return ok(rows.value[0] ?? null);
  }

  private async fetch(
    filter: Partial<AuditFilter> & Pick<AuditFilter, 'scope' | 'organizationId'>,
    paging: Readonly<Record<string, unknown>>,
  ): AsyncResult<AuditEntry[]> {
    const response = await this.rpc.rpc(AUDIT_LIST_RPC, {
      p_scope: filter.scope,
      p_organization_id: filter.organizationId,
      p_actor_id: filter.actorId ?? null,
      p_actor_type: filter.actorType ?? null,
      p_action: filter.action ?? null,
      p_action_prefix: filter.actionPrefix ?? null,
      p_subject_type: filter.subjectType ?? null,
      p_subject_id: filter.subjectId ?? null,
      p_correlation_id: filter.correlationId ?? null,
      p_from: filter.from?.toISOString() ?? null,
      p_to: filter.to?.toISOString() ?? null,
      ...paging,
    });
    if (response.error) return err(mapRpcError(response.error));
    const rows = parseRows(AuditEntryRowSchema, response.data);
    return rows.ok ? ok(rows.value.map(auditEntryFromRow)) : rows;
  }
}
