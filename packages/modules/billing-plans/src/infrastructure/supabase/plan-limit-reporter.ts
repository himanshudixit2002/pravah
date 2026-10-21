import { ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { type PlanLimitReporter } from '../../domain/ports';
import { type BillingDb } from './client';
import { callRpc } from './rpc';

/** `billing_report_limit_reached` appends `PlanLimitReached` to the outbox for any member. */
export class SupabasePlanLimitReporter implements PlanLimitReporter {
  constructor(private readonly db: BillingDb) {}

  async report(input: Parameters<PlanLimitReporter['report']>[0]): AsyncResult<void> {
    const result = await callRpc(
      this.db,
      'billing_report_limit_reached',
      {
        p_org: input.organizationId,
        p_limit_key: input.limitKey,
        p_limit: input.limit,
        p_used: input.used,
        p_correlation: input.correlationId,
      },
      z.unknown(),
    );
    return result.ok ? ok() : result;
  }
}
