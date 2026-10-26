import { FUNNEL_COUNTERS, type CampaignChange, type FunnelCounter } from '../../domain/campaigns';
import { type ClaimChange } from '../../domain/claims';
import { type BillChange, type ExpenseDelta } from '../../domain/costs';
import { type DrawChange } from '../../domain/draws';
import { type OrderChange } from '../../domain/orders';
import { type PlatformDelta, type SubscriptionChange } from '../../domain/platform';
import { type InvoiceFactInput, type SalesAdjustmentInput } from '../../domain/sales';
import { type StockChange, type StockItemKey } from '../../domain/stock';

/**
 * Domain values → the jsonb arguments of the `reporting_apply_*` functions: snake_case keys and
 * money / quantities as integer strings, so no amount ever passes through a JSON number.
 */
type Json = Record<string, unknown>;

const s = (value: bigint): string => value.toString();

export function invoiceFactPayload(fact: InvoiceFactInput): Json {
  return {
    organization_id: fact.organizationId,
    invoice_id: fact.invoiceId,
    branch_id: fact.branchId,
    customer_id: fact.customerId,
    day: fact.day,
    due_day: fact.dueDay,
    currency: fact.currency,
    subtotal_minor: s(fact.subtotal),
    discount_minor: s(fact.discount),
    tax_minor: s(fact.tax),
    total_minor: s(fact.total),
    lines: fact.lines.map((line) => ({
      product_id: line.productId,
      variant_id: line.variantId,
      label: line.label,
      unit: line.unit,
      quantity_scaled: s(line.quantityScaled),
      revenue_minor: s(line.revenue),
    })),
  };
}

export function adjustmentPayload(adjustment: SalesAdjustmentInput): Json {
  return {
    organization_id: adjustment.organizationId,
    kind: adjustment.kind,
    document_type: adjustment.documentType,
    document_id: adjustment.documentId,
    day: adjustment.day,
    currency: adjustment.currency,
    amount_minor: s(adjustment.amount),
    taxable_minor: s(adjustment.taxable),
    method: adjustment.method,
  };
}

export function orderPayload(change: OrderChange): Json {
  return {
    organization_id: change.organizationId,
    order_id: change.orderId,
    customer_id: change.customerId,
    status: change.status,
    at: change.at.toISOString(),
    placement:
      change.placement === null
        ? null
        : {
            branch_id: change.placement.branchId,
            day: change.placement.day,
            total_minor: s(change.placement.total),
            currency: change.placement.currency,
          },
  };
}

export function expensePayload(delta: ExpenseDelta): Json {
  const m = delta.measures;
  return {
    organization_id: delta.organizationId,
    day: delta.day,
    currency: delta.currency,
    expenses_minor: s(m.expenses),
    expense_tax_minor: s(m.expenseTax),
    bill_expenses_minor: s(m.billExpenses),
    purchases_minor: s(m.purchases),
    cogs_minor: s(m.cogs),
    promo_cost_minor: s(m.promoCost),
  };
}

export function billPayload(change: BillChange): Json {
  const base = {
    kind: change.kind,
    organization_id: change.organizationId,
    bill_id: change.billId,
  };
  return change.kind === 'recorded'
    ? {
        ...base,
        vendor_id: change.record.vendorId,
        day: change.record.day,
        due_day: change.record.dueDay,
        total_minor: s(change.record.total),
        currency: change.record.currency,
      }
    : { ...base, amount_minor: s(change.amount) };
}

function itemPayload(item: StockItemKey): Json {
  return {
    organization_id: item.organizationId,
    location_id: item.locationId,
    product_id: item.productId,
    variant_id: item.variantId,
  };
}

export function stockPayload(change: StockChange): Json {
  if (change.kind === 'snapshot') {
    const snap = change.snapshot;
    return {
      kind: 'snapshot',
      item: itemPayload(snap.item),
      on_hand_scaled: s(snap.onHandScaled),
      reorder_scaled: s(snap.reorderScaled),
      unit: snap.unit,
      at: snap.at.toISOString(),
    };
  }
  return {
    kind: 'deltas',
    deltas: change.deltas.map((delta) => ({
      ...itemPayload(delta.item),
      delta_scaled: s(delta.deltaScaled),
      unit: delta.unit,
      at: delta.at.toISOString(),
    })),
  };
}

const INCREMENT_COLUMNS: Readonly<Record<FunnelCounter, string>> = {
  rewardsGranted: 'rewards_granted',
  issued: 'issued',
  claimsSubmitted: 'claims_submitted',
  claimed: 'claimed',
  claimsRejected: 'claims_rejected',
  redeemed: 'redeemed',
  couponRedemptions: 'coupon_redemptions',
  expired: 'expired',
  revoked: 'revoked',
};

export function campaignPayload(change: CampaignChange): Json {
  const increments: Json = {};
  for (const counter of FUNNEL_COUNTERS) {
    const value = change.increments[counter];
    if (value !== undefined) increments[INCREMENT_COLUMNS[counter]] = value;
  }
  const details = change.status?.details ?? null;
  return {
    organization_id: change.organizationId,
    campaign_id: change.campaignId,
    at: change.at.toISOString(),
    status:
      change.status === null
        ? null
        : {
            status: change.status.status,
            details:
              details === null
                ? null
                : {
                    name: details.name,
                    template_key: details.templateKey,
                    starts_at: details.startsAt.toISOString(),
                    ends_at: details.endsAt?.toISOString() ?? null,
                  },
          },
    increments,
    reward_cost_minor: s(change.rewardCost),
    currency: change.currency,
    branch:
      change.branch === null
        ? null
        : {
            key: change.branch.key,
            redeemed: change.branch.performance.redeemed,
            reward_cost_minor: s(change.branch.performance.rewardCost),
          },
    participant: change.participant,
    invoice_id: change.invoiceId,
  };
}

export function claimPayload(change: ClaimChange): Json {
  return {
    kind: change.kind,
    organization_id: change.organizationId,
    claim_id: change.claimId,
    campaign_id: change.campaignId,
    customer_id: change.customerId,
    requires_review: change.requiresReview,
    at: change.at.toISOString(),
  };
}

export function drawPayload(change: DrawChange): Json {
  const base = {
    kind: change.kind,
    organization_id: change.organizationId,
    draw_id: change.drawId,
    campaign_id: change.campaignId,
  };
  switch (change.kind) {
    case 'scheduled':
      return {
        ...base,
        scheduled_at: change.scheduledAt.toISOString(),
        at: change.at.toISOString(),
      };
    case 'completed':
      return {
        ...base,
        completed_at: change.completedAt.toISOString(),
        entry_count: change.entryCount,
        winner_count: change.winnerCount,
      };
    case 'entries':
      return { ...base, customer_id: change.customerId, entries: change.entries };
  }
}

export function platformPayload(delta: PlatformDelta): Json {
  return {
    day: delta.day,
    signups: delta.signups,
    new_orgs: delta.newOrgs,
    campaigns_activated: delta.campaignsActivated,
    vouchers_issued: delta.vouchersIssued,
    vouchers_redeemed: delta.vouchersRedeemed,
    online_payments_minor: s(delta.onlinePayments),
    billing_revenue_minor: s(delta.billingRevenue),
  };
}

export function subscriptionPayload(change: SubscriptionChange): Json {
  return {
    organization_id: change.organizationId,
    plan_code: change.planCode,
    status: change.status,
    effective_at: change.effectiveAt.toISOString(),
    mrr_minor: s(change.mrr),
    currency: change.currency,
  };
}
