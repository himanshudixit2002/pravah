import { asId, ok, type AsyncResult, type Clock, type CustomerId } from '@pravah/kernel';
import {
  computeAging,
  type AgingItem,
  type AgingKind,
  type AgingSnapshot,
} from '../../domain/aging';
import { classifyParticipants, type CampaignState } from '../../domain/campaigns';
import { billOutstanding } from '../../domain/costs';
import { addDays, startOfMonth, type LocalDate } from '../../domain/local-date';
import { addMeasures, emptyMeasures } from '../../domain/measures';
import { totalMrr } from '../../domain/platform';
import { type ReadModelMaintenance, type RefreshReport } from '../../domain/ports';
import { isCounted, outstandingOf } from '../../domain/sales';
import { stockItemKey } from '../../domain/stock';
import { key, type DailySalesRow, type InMemoryReportingDatabase } from './database';

/** Campaigns that ended longer ago than this are no longer recomputed by the refresh. */
export const CAMPAIGN_REFRESH_WINDOW_DAYS = 90;
/** Stock deltas older than this can no longer move a snapshot that arrives late. */
export const STOCK_DELTA_RETENTION_DAYS = 90;

/** The derived campaign metrics, from the link tables and the invoice and customer facts. */
export function deriveCampaign(
  db: InMemoryReportingDatabase,
  campaign: CampaignState,
): CampaignState {
  let attributedRevenue = 0n;
  for (const invoiceId of db.campaignInvoices.get(campaign.campaignId) ?? []) {
    const fact = db.invoiceFacts.get(invoiceId);
    if (fact?.issue != null && isCounted(fact) && fact.organizationId === campaign.organizationId) {
      attributedRevenue += fact.issue.total;
    }
  }
  const participants = [...(db.campaignParticipants.get(campaign.campaignId)?.keys() ?? [])].map(
    (id) => asId<'CustomerId'>(id),
  );
  const createdAt = (customerId: CustomerId) =>
    db.customers.get(key(campaign.organizationId, customerId))?.createdAt ?? null;
  const split = classifyParticipants(participants, createdAt, campaign.startsAt);
  return { ...campaign, derived: { attributedRevenue, ...split } };
}

/** Mirrors `reporting_refresh` and `reporting_snapshot_aging`. */
export class InMemoryMaintenance implements ReadModelMaintenance {
  constructor(
    private readonly db: InMemoryReportingDatabase,
    private readonly clock: Clock,
  ) {}

  refresh(today: LocalDate): AsyncResult<RefreshReport> {
    this.refreshMonthly();
    const agingSnapshots = this.writeAging(today);
    const campaignsRefreshed = this.refreshCampaigns(today);
    const row = this.db.platformRow(today);
    this.db.platformDays.set(today, {
      ...row,
      campaignsActive: [...this.db.campaigns.values()].filter((c) => c.status === 'active').length,
      mrr: totalMrr(this.db.subscriptions.values()),
    });
    const prunedStockDeltas = this.pruneStockDeltas(today);
    return Promise.resolve(
      ok({ agingSnapshots, campaignsRefreshed, prunedStockDeltas, day: today }),
    );
  }

  snapshotAging(day: LocalDate): AsyncResult<number> {
    return Promise.resolve(ok(this.writeAging(day)));
  }

  private refreshMonthly(): void {
    const monthly = new Map<string, DailySalesRow>();
    for (const row of this.db.dailySales.values()) {
      const month = startOfMonth(row.day);
      const k = key(row.organizationId, row.branchId, month);
      const current = monthly.get(k);
      monthly.set(k, {
        organizationId: row.organizationId,
        branchId: row.branchId,
        day: month,
        currency: row.currency,
        measures: addMeasures(current?.measures ?? emptyMeasures(), row.measures),
      });
    }
    this.db.monthly = monthly;
  }

  private writeAging(day: LocalDate): number {
    const receivables = new Map<string, AgingItem[]>();
    for (const fact of this.db.invoiceFacts.values()) {
      if (fact.issue === null || !isCounted(fact)) continue;
      const items = receivables.get(fact.organizationId) ?? [];
      items.push({
        documentDay: fact.issue.day,
        dueDay: fact.issue.dueDay,
        outstanding: outstandingOf(fact),
        currency: fact.issue.currency,
      });
      receivables.set(fact.organizationId, items);
    }
    const payables = new Map<string, AgingItem[]>();
    for (const bill of this.db.billFacts.values()) {
      if (bill.record === null) continue;
      const items = payables.get(bill.organizationId) ?? [];
      items.push({
        documentDay: bill.record.day,
        dueDay: bill.record.dueDay,
        outstanding: billOutstanding(bill),
        currency: bill.record.currency,
      });
      payables.set(bill.organizationId, items);
    }
    return this.store('receivable', day, receivables) + this.store('payable', day, payables);
  }

  private store(kind: AgingKind, day: LocalDate, byOrganization: Map<string, AgingItem[]>): number {
    let written = 0;
    for (const [organizationId, items] of byOrganization) {
      const snapshots: AgingSnapshot[] = computeAging(
        asId<'OrganizationId'>(organizationId),
        kind,
        day,
        items,
      );
      for (const snapshot of snapshots) {
        this.db.agingSnapshots.set(key(organizationId, kind, day, snapshot.currency), snapshot);
        written += 1;
      }
    }
    return written;
  }

  private refreshCampaigns(today: LocalDate): number {
    const cutoff = addDays(today, -CAMPAIGN_REFRESH_WINDOW_DAYS);
    let refreshed = 0;
    for (const campaign of this.db.campaigns.values()) {
      const endedLongAgo =
        campaign.status === 'ended' &&
        campaign.statusAt !== null &&
        campaign.statusAt.toISOString().slice(0, 10) < cutoff;
      if (endedLongAgo) continue;
      this.db.campaigns.set(campaign.campaignId, {
        ...deriveCampaign(this.db, campaign),
        derivedAt: this.clock.now(),
      });
      refreshed += 1;
    }
    return refreshed;
  }

  /** Drops deltas a snapshot already contains, and very old ones no late snapshot can need. */
  private pruneStockDeltas(today: LocalDate): number {
    const oldest = addDays(today, -STOCK_DELTA_RETENTION_DAYS);
    let pruned = 0;
    for (const [k, delta] of this.db.stockDeltas) {
      const snapshot = this.db.lowStock.get(stockItemKey(delta.item));
      const covered = snapshot !== undefined && delta.at.getTime() <= snapshot.alertedAt.getTime();
      if (covered || delta.at.toISOString().slice(0, 10) < oldest) {
        this.db.stockDeltas.delete(k);
        pruned += 1;
      }
    }
    return pruned;
  }
}
