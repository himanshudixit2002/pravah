import { ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type CampaignChange } from '../../domain/campaigns';
import { type ClaimChange } from '../../domain/claims';
import { type BillChange, type ExpenseDelta } from '../../domain/costs';
import { type DrawChange } from '../../domain/draws';
import { type LocalDate } from '../../domain/local-date';
import { type OrderChange } from '../../domain/orders';
import { type PlatformDelta, type SubscriptionChange } from '../../domain/platform';
import {
  type ApplyOutcome,
  type CostProjectionStore,
  type GrowthProjectionStore,
  type PlatformProjectionStore,
  type ReadModelMaintenance,
  type RefreshReport,
  type SalesProjectionStore,
} from '../../domain/ports';
import { type InvoiceFactInput, type SalesAdjustmentInput } from '../../domain/sales';
import { type StockChange } from '../../domain/stock';
import { one, type SupabaseClientLike } from './client';
import {
  adjustmentPayload,
  billPayload,
  campaignPayload,
  claimPayload,
  drawPayload,
  expensePayload,
  invoiceFactPayload,
  orderPayload,
  platformPayload,
  stockPayload,
  subscriptionPayload,
} from './payloads';
import { ApplyOutcomeSchema, CountSchema, RefreshResultSchema } from './rows';

/** RPC names of the projection writes (service role only). */
export const PROJECTION_RPC = {
  invoiceIssued: 'reporting_apply_invoice_issued',
  invoiceVoided: 'reporting_apply_invoice_voided',
  dailySales: 'reporting_apply_daily_sales',
  order: 'reporting_apply_order',
  expense: 'reporting_apply_expense',
  bill: 'reporting_apply_bill',
  stock: 'reporting_apply_stock',
  campaign: 'reporting_apply_campaign',
  claim: 'reporting_apply_claim',
  draw: 'reporting_apply_draw',
  customer: 'reporting_apply_customer',
  platform: 'reporting_apply_platform',
  subscription: 'reporting_apply_subscription',
  snapshotAging: 'reporting_snapshot_aging',
  refresh: 'reporting_refresh',
} as const;

async function apply(
  client: SupabaseClientLike,
  fn: string,
  args: Record<string, unknown>,
): AsyncResult<ApplyOutcome> {
  const outcome = await one(client.rpc(fn, args), ApplyOutcomeSchema);
  if (!outcome.ok) return outcome;
  // A function that returned nothing applied nothing it could report; treat as applied.
  return ok(outcome.value ?? 'applied');
}

export class SupabaseSalesProjectionStore implements SalesProjectionStore {
  constructor(private readonly client: SupabaseClientLike) {}

  applyInvoiceIssued(eventId: string, fact: InvoiceFactInput): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.invoiceIssued, {
      p_event_id: eventId,
      p_fact: invoiceFactPayload(fact),
    });
  }

  applyInvoiceVoided(
    eventId: string,
    organizationId: OrganizationId,
    invoiceId: string,
  ): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.invoiceVoided, {
      p_event_id: eventId,
      p_organization_id: organizationId,
      p_invoice_id: invoiceId,
    });
  }

  applySalesAdjustment(
    eventId: string,
    adjustment: SalesAdjustmentInput,
  ): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.dailySales, {
      p_event_id: eventId,
      p_adjustment: adjustmentPayload(adjustment),
    });
  }

  applyOrder(eventId: string, change: OrderChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.order, {
      p_event_id: eventId,
      p_change: orderPayload(change),
    });
  }
}

export class SupabaseCostProjectionStore implements CostProjectionStore {
  constructor(private readonly client: SupabaseClientLike) {}

  applyExpense(eventId: string, delta: ExpenseDelta): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.expense, {
      p_event_id: eventId,
      p_delta: expensePayload(delta),
    });
  }

  applyBill(eventId: string, change: BillChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.bill, {
      p_event_id: eventId,
      p_change: billPayload(change),
    });
  }

  applyStock(eventId: string, change: StockChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.stock, {
      p_event_id: eventId,
      p_change: stockPayload(change),
    });
  }
}

export class SupabaseGrowthProjectionStore implements GrowthProjectionStore {
  constructor(private readonly client: SupabaseClientLike) {}

  applyCampaign(eventId: string, change: CampaignChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.campaign, {
      p_event_id: eventId,
      p_change: campaignPayload(change),
    });
  }

  applyClaim(eventId: string, change: ClaimChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.claim, {
      p_event_id: eventId,
      p_change: claimPayload(change),
    });
  }

  applyDraw(eventId: string, change: DrawChange): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.draw, {
      p_event_id: eventId,
      p_change: drawPayload(change),
    });
  }

  applyCustomer(
    eventId: string,
    organizationId: OrganizationId,
    customerId: string,
    createdAt: Date,
    createdDay: LocalDate,
  ): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.customer, {
      p_event_id: eventId,
      p_organization_id: organizationId,
      p_customer_id: customerId,
      p_created_at: createdAt.toISOString(),
      p_created_day: createdDay,
    });
  }
}

export class SupabasePlatformProjectionStore implements PlatformProjectionStore {
  constructor(private readonly client: SupabaseClientLike) {}

  applyPlatform(eventId: string, delta: PlatformDelta): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.platform, {
      p_event_id: eventId,
      p_delta: platformPayload(delta),
    });
  }

  applySubscription(
    eventId: string,
    change: SubscriptionChange,
    today: LocalDate,
  ): AsyncResult<ApplyOutcome> {
    return apply(this.client, PROJECTION_RPC.subscription, {
      p_event_id: eventId,
      p_change: subscriptionPayload(change),
      p_today: today,
    });
  }
}

export class SupabaseMaintenance implements ReadModelMaintenance {
  constructor(private readonly client: SupabaseClientLike) {}

  async refresh(today: LocalDate): AsyncResult<RefreshReport> {
    const row = await one(
      this.client.rpc(PROJECTION_RPC.refresh, { p_today: today }),
      RefreshResultSchema,
    );
    if (!row.ok) return row;
    const r = row.value;
    return ok({
      day: r?.day ?? today,
      agingSnapshots: r?.aging_snapshots ?? 0,
      campaignsRefreshed: r?.campaigns_refreshed ?? 0,
      prunedStockDeltas: r?.pruned_stock_deltas ?? 0,
    });
  }

  async snapshotAging(day: LocalDate): AsyncResult<number> {
    const written = await one(
      this.client.rpc(PROJECTION_RPC.snapshotAging, { p_day: day }),
      CountSchema,
    );
    return written.ok ? ok(written.value ?? 0) : written;
  }
}
