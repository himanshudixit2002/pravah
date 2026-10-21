import {
  err,
  ok,
  pageFromRows,
  type ActorContext,
  type AsyncResult,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import {
  type ImpersonationSession,
  type ImpersonationSessionId,
  type NewImpersonationSession,
} from '../domain/impersonation';
import { type ImpersonationFilter, type ImpersonationSessions } from '../domain/ports';
import { decodeKeysetCursor, encodeKeysetCursor } from './keyset-cursor';
import {
  ImpersonationSessionRowSchema,
  impersonationSessionFromRow,
  parseRow,
  parseRows,
} from './rows';
import { type RpcClient } from './rpc-client';
import { mapRpcError } from './supabase-errors';

export const IMPERSONATION_START_RPC = 'audit_start_impersonation';
export const IMPERSONATION_END_RPC = 'audit_end_impersonation';
export const IMPERSONATION_LIST_RPC = 'audit_list_impersonation_sessions';

/** Start/end write the session and its audit entry in one SQL transaction; reads apply RLS. */
export class SupabaseImpersonationSessions implements ImpersonationSessions {
  constructor(private readonly rpc: RpcClient) {}

  async start(
    session: NewImpersonationSession,
    ctx: ActorContext,
  ): AsyncResult<ImpersonationSession> {
    const minutes = Math.round(
      (session.expiresAt.getTime() - session.startedAt.getTime()) / 60_000,
    );
    const response = await this.rpc.rpc(IMPERSONATION_START_RPC, {
      p_organization_id: session.organizationId,
      p_target_user_id: session.targetUserId,
      p_consent_reference: session.consentReference,
      p_reason: session.reason,
      p_max_minutes: minutes,
      p_ip: session.ip,
      p_device: session.device,
      p_correlation_id: ctx.correlationId,
    });
    return this.one(response.error, response.data);
  }

  async end(id: ImpersonationSessionId, ctx: ActorContext): AsyncResult<ImpersonationSession> {
    const response = await this.rpc.rpc(IMPERSONATION_END_RPC, {
      p_session_id: id,
      p_correlation_id: ctx.correlationId,
    });
    return this.one(response.error, response.data);
  }

  async findById(
    id: ImpersonationSessionId,
    filter: ImpersonationFilter,
  ): AsyncResult<ImpersonationSession | null> {
    const rows = await this.fetch(filter, {
      p_id: id,
      p_cursor_started_at: null,
      p_cursor_id: null,
      p_limit: 1,
    });
    if (!rows.ok) return rows;
    return ok(rows.value[0] ?? null);
  }

  async list(
    filter: ImpersonationFilter,
    page: PageRequest,
  ): AsyncResult<Page<ImpersonationSession>> {
    const cursor = decodeKeysetCursor(page.cursor);
    if (!cursor.ok) return cursor;
    const rows = await this.fetch(filter, {
      p_id: null,
      p_cursor_started_at: cursor.value?.at.toISOString() ?? null,
      p_cursor_id: cursor.value?.id ?? null,
      p_limit: page.limit + 1,
    });
    if (!rows.ok) return rows;
    return ok(
      pageFromRows(rows.value, page.limit, (row) =>
        encodeKeysetCursor({ at: row.startedAt, id: row.id }),
      ),
    );
  }

  private one(
    error: { readonly message: string; readonly code?: string | null | undefined } | null,
    data: unknown,
  ): AsyncResult<ImpersonationSession> {
    if (error) return Promise.resolve(err(mapRpcError(error)));
    const row = parseRow(ImpersonationSessionRowSchema, data);
    return Promise.resolve(row.ok ? ok(impersonationSessionFromRow(row.value)) : row);
  }

  private async fetch(
    filter: ImpersonationFilter,
    paging: Readonly<Record<string, unknown>>,
  ): AsyncResult<ImpersonationSession[]> {
    const response = await this.rpc.rpc(IMPERSONATION_LIST_RPC, {
      p_organization_id: filter.organizationId ?? null,
      p_admin_user_id: filter.adminUserId ?? null,
      p_target_user_id: filter.targetUserId ?? null,
      p_active_only: filter.activeOnly ?? false,
      ...paging,
    });
    if (response.error) return err(mapRpcError(response.error));
    const rows = parseRows(ImpersonationSessionRowSchema, response.data);
    return rows.ok ? ok(rows.value.map(impersonationSessionFromRow)) : rows;
  }
}
