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
 * Applies the retention policy from the scheduled job (service context). The purge is
 * platform-wide, so no signed-in user runs it, platform admins included: `audit_purge_expired` is
 * granted to the service role alone and checks the role again inside. The store records each purge
 * (each batch, for the Supabase adapter) as a platform audit entry in the same transaction.
 */
export class PurgeExpiredAuditEntriesUseCase {
  constructor(private readonly retention: AuditRetention) {}

  async execute(
    input: RetentionPolicyInput,
    ctx: ActorContext,
  ): AsyncResult<PurgeExpiredAuditEntriesOutput> {
    if (!isServiceContext(ctx)) {
      return err(
        CommonErrors.Forbidden({ reason: 'the retention purge runs in a service context' }),
      );
    }
    const parsed = parseInput(RetentionPolicyInputSchema, input);
    if (!parsed.ok) return parsed;
    const policy = createRetentionPolicy(parsed.value);
    if (!policy.ok) return policy;
    const outcome = await this.retention.purgeExpired(policy.value);
    if (!outcome.ok) return outcome;
    return ok({ deleted: outcome.value.deleted, policy: policy.value });
  }
}
