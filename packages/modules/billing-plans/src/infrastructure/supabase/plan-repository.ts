import { ok, type AsyncResult } from '@pravah/kernel';
import { z } from 'zod';
import { type Plan, type PlanCode } from '../../domain/plan';
import { type PlanRepository } from '../../domain/ports';
import { type BillingDb } from './client';
import { PlanRowSchema, planFromRow } from './rows';
import { callRpc, fromResponse } from './rpc';

const PLAN_SELECT = '*, plan_features(*), plan_limits(*)';

/** Plans are readable by everyone (RLS); writes go through `billing_admin_update_plan`. */
export class SupabasePlanRepository implements PlanRepository {
  constructor(private readonly db: BillingDb) {}

  async findByCode(code: PlanCode): AsyncResult<Plan | null> {
    const response = await this.db.from('plans').select(PLAN_SELECT).eq('code', code).maybeSingle();
    const row = fromResponse(response, PlanRowSchema.nullable(), 'plans');
    if (!row.ok) return row;
    return row.value === null ? ok(null) : planFromRow(row.value);
  }

  listPublic(): AsyncResult<readonly Plan[]> {
    return this.list(true);
  }

  listAll(): AsyncResult<readonly Plan[]> {
    return this.list(false);
  }

  async save(plan: Plan, expectedVersion: number | null): AsyncResult<Plan> {
    const result = await callRpc(
      this.db,
      'billing_admin_update_plan',
      { p_plan: toPlanJson(plan, expectedVersion) },
      PlanRowSchema,
    );
    if (!result.ok) return result;
    return planFromRow(result.value);
  }

  private async list(publicOnly: boolean): AsyncResult<readonly Plan[]> {
    let query = this.db.from('plans').select(PLAN_SELECT);
    if (publicOnly) query = query.eq('is_public', true);
    const response = await query
      .order('sort_order', { ascending: true })
      .order('code', { ascending: true });
    const rows = fromResponse(response, z.array(PlanRowSchema), 'plans');
    if (!rows.ok) return rows;
    const plans: Plan[] = [];
    for (const row of rows.value) {
      const plan = planFromRow(row);
      if (!plan.ok) return plan;
      plans.push(plan.value);
    }
    return ok(plans);
  }
}

/** The jsonb document `billing_admin_update_plan` expects. */
export function toPlanJson(plan: Plan, expectedVersion: number | null): Record<string, unknown> {
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description,
    priceMonthMinor: plan.priceMonth.amount.toString(),
    priceYearMinor: plan.priceYear.amount.toString(),
    currency: plan.priceMonth.currency.code,
    trialDays: plan.trialDays,
    isPublic: plan.isPublic,
    sortOrder: plan.sortOrder,
    features: [...plan.features],
    limits: { ...plan.limits },
    expectedVersion,
  };
}
