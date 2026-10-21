import { err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { prepareAuditEntry, type AuditEntry, type AuditRecordInput } from '../domain/audit-entry';
import { type AuditRetention, type AuditTrail, type PurgeOutcome } from '../domain/ports';
import { type RetentionPolicy } from '../domain/retention';
import { AuditEntryRowSchema, auditEntryFromRow, parseRow } from './rows';
import { type RpcClient } from './rpc-client';
import { mapRpcError } from './supabase-errors';

export const AUDIT_RECORD_RPC = 'audit_record';
export const AUDIT_PURGE_RPC = 'audit_purge_expired';

/**
 * Writes through `audit_record`, a security-definer function that validates membership for
 * signed-in users and honours actor/time overrides only for the service role. The same adapter
 * therefore serves server actions (user client) and workers (service client).
 */
export class SupabaseAuditTrail implements AuditTrail, AuditRetention {
  constructor(private readonly rpc: RpcClient) {}

  async record(input: AuditRecordInput, ctx: ActorContext): AsyncResult<AuditEntry> {
    const prepared = prepareAuditEntry(input, ctx);
    if (!prepared.ok) return prepared;
    const entry = prepared.value;
    const response = await this.rpc.rpc(AUDIT_RECORD_RPC, {
      p_action: entry.action,
      p_subject_type: entry.subjectType,
      p_subject_id: entry.subjectId,
      p_organization_id: entry.organizationId,
      p_before: entry.before,
      p_after: entry.after,
      p_actor_id: entry.actorId,
      p_actor_type: entry.actorType,
      p_ip: entry.ip,
      p_device: entry.device,
      p_correlation_id: entry.correlationId,
      p_event_id: entry.eventId,
      p_occurred_at: entry.occurredAt.toISOString(),
    });
    if (response.error) return err(mapRpcError(response.error));
    const row = parseRow(AuditEntryRowSchema, response.data);
    return row.ok ? ok(auditEntryFromRow(row.value)) : row;
  }

  async purgeExpired(policy: RetentionPolicy): AsyncResult<PurgeOutcome> {
    const response = await this.rpc.rpc(AUDIT_PURGE_RPC, {
      p_default_days: policy.defaultDays,
      p_financial_days: policy.financialDays,
    });
    if (response.error) return err(mapRpcError(response.error));
    const deleted = parseRow(z.number().int().nonnegative(), response.data);
    return deleted.ok ? ok({ deleted: deleted.value }) : deleted;
  }
}
