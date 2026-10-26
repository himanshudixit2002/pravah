import { Money, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { eachDay } from '../../domain/local-date';
import { type DayRange } from '../../domain/period';
import { type PlanPrice } from '../../domain/platform';
import {
  type DashboardSearchIndex,
  type PlanPricing,
  type PlatformReadModel,
} from '../../domain/ports';
import { type PlatformAnalyticsResult } from '../../domain/read-models';
import { type SearchHit, type SearchKind } from '../../domain/search';
import { RowShapeInvalid, one, type SupabaseClientLike } from './client';
import { PlanPriceResultSchema, PlatformAnalyticsResultSchema, SearchHitsSchema } from './rows';

export const QUERY_RPC = {
  platformAnalytics: 'reporting_platform_analytics',
  search: 'reporting_search',
  planPrice: 'reporting_plan_price',
} as const;

/** `reporting_platform_analytics`: platform admins (or the service role) only. */
export class SupabasePlatformReadModel implements PlatformReadModel {
  constructor(private readonly client: SupabaseClientLike) {}

  async analytics(range: DayRange): AsyncResult<PlatformAnalyticsResult> {
    const result = await one(
      this.client.rpc(QUERY_RPC.platformAnalytics, { p_from: range.from, p_to: range.to }),
      PlatformAnalyticsResultSchema,
    );
    if (!result.ok) return result;
    if (result.value === null) return err(RowShapeInvalid({ reason: 'no platform analytics' }));
    const r = result.value;
    const byDay = new Map(r.days.map((d) => [d.day, d]));
    return ok({
      range,
      days: eachDay(range.from, range.to).map((day) => {
        const d = byDay.get(day);
        return {
          day,
          signups: d?.signups ?? 0,
          newOrgs: d?.new_orgs ?? 0,
          activeOrgs: d?.active_orgs ?? 0,
          invoices: d?.invoices ?? 0,
          gmv: d?.gmv_minor ?? 0n,
          campaignsActive: d?.campaigns_active ?? 0,
          campaignsActivated: d?.campaigns_activated ?? 0,
          vouchersIssued: d?.vouchers_issued ?? 0,
          vouchersRedeemed: d?.vouchers_redeemed ?? 0,
          onlinePayments: d?.online_payments_minor ?? 0n,
          billingRevenue: d?.billing_revenue_minor ?? 0n,
          mrr: d?.mrr_minor ?? 0n,
        };
      }),
      activeOrganizations: r.active_organizations,
      currentMrr: r.current_mrr_minor,
      payingSubscriptions: r.paying_subscriptions,
    });
  }
}

/** `reporting_search`: trigram search over invoices, customers, products and campaigns. */
export class SupabaseSearchIndex implements DashboardSearchIndex {
  constructor(private readonly client: SupabaseClientLike) {}

  async search(
    organizationId: OrganizationId,
    query: string,
    kinds: readonly SearchKind[],
    limit: number,
  ): AsyncResult<readonly SearchHit[]> {
    const hits = await one(
      this.client.rpc(QUERY_RPC.search, {
        p_org: organizationId,
        p_q: query,
        p_kinds: kinds,
        p_limit: limit,
      }),
      SearchHitsSchema,
    );
    return hits.ok ? ok(hits.value ?? []) : hits;
  }
}

/** `reporting_plan_price`: billing-plans' price for the organization's billing cycle. */
export class SupabasePlanPricing implements PlanPricing {
  constructor(private readonly client: SupabaseClientLike) {}

  async priceOf(organizationId: OrganizationId, planCode: string): AsyncResult<PlanPrice | null> {
    const price = await one(
      this.client.rpc(QUERY_RPC.planPrice, {
        p_organization_id: organizationId,
        p_plan_code: planCode,
      }),
      PlanPriceResultSchema,
    );
    if (!price.ok) return price;
    const p = price.value;
    return ok(
      p === null
        ? null
        : { planCode: p.plan_code, cycle: p.cycle, amount: Money.of(p.amount_minor, p.currency) },
    );
  }
}
