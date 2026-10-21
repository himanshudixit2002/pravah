import { CommonErrors, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import {
  RetentionPolicyInputSchema,
  type PurgeExpiredAuditEntriesOutput,
  type RetentionPolicyInput,
} from '../contracts/retention';
import { isServiceContext } from '../domain/audit-entry';
import { type AuditRetention } from '../domain/ports';
import { createRetentionPolicy } from '../domain/retention';
import { parseInput } from './validation';

/**
 * Applies the retention policy: a scheduled job (service context) or a platform admin runs it.
 * The store records the purge as a platform audit entry in the same transaction.
 */
export class PurgeExpiredAuditEntriesUseCase {
  constructor(private readonly retention: AuditRetention) {}

  async execute(
    input: RetentionPolicyInput,
    ctx: ActorContext,
  ): AsyncResult<PurgeExpiredAuditEntriesOutput> {
    const allowed = isServiceContext(ctx) || (ctx.actorId !== null && ctx.isPlatformAdmin);
    if (!allowed) return err(CommonErrors.Forbidden({ reason: 'service or platform admin only' }));
    const parsed = parseInput(RetentionPolicyInputSchema, input);
    if (!parsed.ok) return parsed;
    const policy = createRetentionPolicy(parsed.value);
    if (!policy.ok) return policy;
    const outcome = await this.retention.purgeExpired(policy.value);
    if (!outcome.ok) return outcome;
    return ok({ deleted: outcome.value.deleted, policy: policy.value });
  }
}
