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

/** Rows one `audit_purge_expired` call deletes at most: its own default `p_limit`. */
export const DEFAULT_PURGE_BATCH_SIZE = 10_000;
/** Calls one purge run makes at most, so a nightly job stays well inside an edge function's time. */
export const DEFAULT_PURGE_MAX_BATCHES = 10;
/** The largest `p_limit` the SQL function accepts. */
const MAX_PURGE_BATCH_SIZE = 100_000;

export interface SupabaseAuditTrailOptions {
  /** `p_limit` of each purge call, 1..100 000. Each call is its own short transaction. */
  readonly purgeBatchSize?: number | undefined;
  /** Upper bound on calls per run; a backlog larger than `batchSize × maxBatches` waits for the next run. */
  readonly purgeMaxBatches?: number | undefined;
}

/**
 * Writes through `audit_record`, a security-definer function that validates membership for
 * signed-in users and honours actor/time/event overrides only for the service role. The same
 * adapter therefore serves server actions (user client) and workers (service client).
 */
export class SupabaseAuditTrail implements AuditTrail, AuditRetention {
  private readonly purgeBatchSize: number;
  private readonly purgeMaxBatches: number;

  constructor(
    private readonly rpc: RpcClient,
    options: SupabaseAuditTrailOptions = {},
  ) {
    this.purgeBatchSize = options.purgeBatchSize ?? DEFAULT_PURGE_BATCH_SIZE;
    this.purgeMaxBatches = options.purgeMaxBatches ?? DEFAULT_PURGE_MAX_BATCHES;
    const batchOk =
      Number.isInteger(this.purgeBatchSize) &&
      this.purgeBatchSize >= 1 &&
      this.purgeBatchSize <= MAX_PURGE_BATCH_SIZE;
    if (!batchOk || !Number.isInteger(this.purgeMaxBatches) || this.purgeMaxBatches < 1) {
      throw new RangeError(
        `purgeBatchSize must be 1..${MAX_PURGE_BATCH_SIZE} and purgeMaxBatches at least 1`,
      );
    }
  }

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

  /**
   * Deletes in batches until one comes back short (nothing expired is left, or a concurrent purge
   * holds the rest: the function skips locked rows) or the run's bound is reached. Every batch
   * commits on its own and records its own `platform.audit.purged` entry, so a failure part-way
   * returns the error but keeps, and audits, what was already deleted.
   */
  async purgeExpired(policy: RetentionPolicy): AsyncResult<PurgeOutcome> {
    let deleted = 0;
    for (let batch = 0; batch < this.purgeMaxBatches; batch += 1) {
      const response = await this.rpc.rpc(AUDIT_PURGE_RPC, {
        p_default_days: policy.defaultDays,
        p_financial_days: policy.financialDays,
        p_limit: this.purgeBatchSize,
      });
      if (response.error) return err(mapRpcError(response.error));
      const count = parseRow(z.number().int().nonnegative(), response.data);
      if (!count.ok) return count;
      deleted += count.value;
      if (count.value < this.purgeBatchSize) break;
    }
    return ok({ deleted });
  }
}
