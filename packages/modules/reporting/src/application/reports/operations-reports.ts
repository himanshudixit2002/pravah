import {
  Money,
  Quantity,
  isUnitCode,
  ok,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { z } from 'zod';
import { LocalDateSchema, UuidSchema } from '../../contracts/common';
import { AGING_BUCKETS, type AgingKind } from '../../domain/aging';
import {
  CAMPAIGN_STATUSES,
  redemptionRateBasisPoints,
  roiBasisPoints,
} from '../../domain/campaigns';
import { todayIn } from '../../domain/calendar';
import { type LocalDate } from '../../domain/local-date';
import { shareBasisPoints } from '../../domain/comparison';
import { reportTable, type ReportTable } from '../../domain/report-table';
import { estimatedOnHand, isStockOut } from '../../domain/stock';
import { requireReportAccess, resolveScope } from '../access';
import { type ReportingDeps } from '../deps';
import { defineReport, type ReportDefinition } from '../report-registry';

type Deps = Pick<ReportingDeps, 'dashboard' | 'calendar'>;

/** Rows a list report returns at most; exports have their own, larger cap. */
const LIST_REPORT_MAX = 1_000;

function quantityOf(scaled: bigint, unit: string): Quantity {
  return Quantity.fromScaled(scaled, isUnitCode(unit) ? unit : 'pcs');
}

function lowStock(deps: Deps): ReportDefinition {
  return defineReport({
    id: 'inventory.low-stock',
    category: 'inventory',
    title: 'Low stock',
    description: 'Items at or under their reorder level, lowest estimated stock first.',
    parametersSchema: z.object({ branchId: UuidSchema.nullish() }),
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      const scope = resolveScope(ctx, params.branchId);
      if (!scope.ok) return scope;
      const items = await deps.dashboard.lowStock(org.value, scope.value, LIST_REPORT_MAX);
      if (!items.ok) return items;
      return ok(
        reportTable(
          [
            { key: 'locationId', label: 'Location id', type: 'text' },
            { key: 'productId', label: 'Product id', type: 'text' },
            { key: 'variantId', label: 'Variant id', type: 'text' },
            { key: 'onHand', label: 'On hand at alert', type: 'quantity' },
            { key: 'estimated', label: 'Estimated now', type: 'quantity' },
            { key: 'reorderLevel', label: 'Reorder level', type: 'quantity' },
            { key: 'stockOut', label: 'Out of stock', type: 'boolean' },
            { key: 'alertedAt', label: 'Alerted at', type: 'datetime' },
          ],
          items.value.map((item) => ({
            locationId: item.item.locationId,
            productId: item.item.productId,
            variantId: item.item.variantId,
            onHand: quantityOf(item.onHandScaled, item.unit),
            estimated: quantityOf(estimatedOnHand(item), item.unit),
            reorderLevel: quantityOf(item.reorderScaled, item.unit),
            stockOut: isStockOut(item),
            alertedAt: item.alertedAt,
          })),
        ),
      );
    },
  });
}

function campaignFunnel(deps: Deps): ReportDefinition {
  return defineReport({
    id: 'campaigns.funnel',
    category: 'campaigns',
    title: 'Campaign funnel',
    description: 'Issued, claimed, redeemed and expired rewards, cost and ROI per campaign.',
    parametersSchema: z.object({ status: z.enum(CAMPAIGN_STATUSES).optional() }),
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      const statuses = params.status === undefined ? CAMPAIGN_STATUSES : [params.status];
      const campaigns = await deps.dashboard.campaigns(org.value, statuses, LIST_REPORT_MAX);
      if (!campaigns.ok) return campaigns;
      const money = (amount: bigint, currency: string | null) =>
        Money.of(amount, currency ?? deps.calendar.currency);
      return ok(
        reportTable(
          [
            { key: 'campaign', label: 'Campaign', type: 'text' },
            { key: 'status', label: 'Status', type: 'text' },
            { key: 'issued', label: 'Issued', type: 'integer' },
            { key: 'claimed', label: 'Claimed', type: 'integer' },
            { key: 'redeemed', label: 'Redeemed', type: 'integer' },
            { key: 'expired', label: 'Expired', type: 'integer' },
            { key: 'revoked', label: 'Revoked', type: 'integer' },
            { key: 'redemptionRate', label: 'Redemption rate', type: 'percent' },
            { key: 'rewardCost', label: 'Reward cost', type: 'money' },
            { key: 'attributedRevenue', label: 'Attributed revenue', type: 'money' },
            { key: 'roi', label: 'ROI', type: 'percent' },
          ],
          campaigns.value.map((c) => ({
            campaign: c.name ?? c.campaignId,
            status: c.status,
            issued: c.counters.issued,
            claimed: c.counters.claimed,
            redeemed: c.counters.redeemed,
            expired: c.counters.expired,
            revoked: c.counters.revoked,
            redemptionRate: redemptionRateBasisPoints(c),
            rewardCost: money(c.rewardCost, c.currency),
            attributedRevenue: money(c.derived.attributedRevenue, c.currency),
            roi: roiBasisPoints(c.derived.attributedRevenue, c.rewardCost),
          })),
        ),
      );
    },
  });
}

const BUCKET_LABELS: Readonly<Record<(typeof AGING_BUCKETS)[number], string>> = {
  '0_30': '0-30 days',
  '31_60': '31-60 days',
  '61_90': '61-90 days',
  '90_plus': 'Over 90 days',
};

async function agingTable(
  deps: Deps,
  organizationId: OrganizationId,
  kind: AgingKind,
  asOf: LocalDate,
): AsyncResult<ReportTable> {
  const snapshot = await deps.dashboard.latestAging(
    organizationId,
    kind,
    asOf,
    deps.calendar.currency,
  );
  if (!snapshot.ok) return snapshot;
  const currency = deps.calendar.currency;
  const total = snapshot.value?.total ?? 0n;
  return ok(
    reportTable(
      [
        { key: 'bucket', label: 'Age', type: 'text' },
        { key: 'amount', label: 'Outstanding', type: 'money' },
        { key: 'share', label: 'Share', type: 'percent' },
      ],
      AGING_BUCKETS.map((bucket) => {
        const amount = snapshot.value?.buckets[bucket] ?? 0n;
        return {
          bucket: BUCKET_LABELS[bucket],
          amount: Money.of(amount, currency),
          share: shareBasisPoints(amount, total),
        };
      }),
      { bucket: 'Total', amount: Money.of(total, currency), share: total === 0n ? null : 10_000n },
    ),
  );
}

function agingReport(deps: Deps, kind: AgingKind): ReportDefinition {
  return defineReport({
    id: kind === 'receivable' ? 'sales.receivables-aging' : 'accounting.payables-aging',
    category: kind === 'receivable' ? 'sales' : 'accounting',
    title: kind === 'receivable' ? 'Receivables ageing' : 'Payables ageing',
    description: 'Outstanding amounts by days past due, from the latest nightly snapshot.',
    parametersSchema: z.object({ asOf: LocalDateSchema.optional() }),
    async run(params, ctx): AsyncResult<ReportTable> {
      const org = requireReportAccess(ctx);
      if (!org.ok) return org;
      return agingTable(deps, org.value, kind, params.asOf ?? todayIn(deps.calendar, ctx.clock));
    },
  });
}

export function operationsReports(deps: Deps): readonly ReportDefinition[] {
  return [
    lowStock(deps),
    campaignFunnel(deps),
    agingReport(deps, 'receivable'),
    agingReport(deps, 'payable'),
  ];
}
