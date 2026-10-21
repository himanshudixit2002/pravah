import {
  LIMIT_KEYS,
  ok,
  type AsyncResult,
  type LimitKey,
  type OrganizationId,
} from '@pravah/kernel';
import { type UsageCounterSource } from '../../domain/ports';
import { type UsageCounts } from '../../domain/usage-meter';
import { type BillingDb } from './client';
import { UsageJsonSchema } from './rows';
import { callRpc } from './rpc';

/** Live SQL counts through `billing_usage(p_org, p_keys)`; tables that do not exist yet count as 0. */
export class SupabaseUsageCounterSource implements UsageCounterSource {
  constructor(private readonly db: BillingDb) {}

  async counts(
    organizationId: OrganizationId,
    keys: readonly LimitKey[] = LIMIT_KEYS,
  ): AsyncResult<UsageCounts> {
    const json = await callRpc(
      this.db,
      'billing_usage',
      { p_org: organizationId, p_keys: [...keys] },
      UsageJsonSchema,
    );
    if (!json.ok) return json;
    const counts: Partial<Record<LimitKey, number>> = {};
    for (const key of keys) counts[key] = json.value[key] ?? 0;
    return ok(counts);
  }
}
