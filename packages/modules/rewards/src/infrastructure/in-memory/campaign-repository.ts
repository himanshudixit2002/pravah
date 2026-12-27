import {
  CommonErrors,
  decodeCursor,
  encodeCursor,
  err,
  ok,
  pageFromRows,
  type AsyncResult,
  type EntitlementService,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
} from '@pravah/kernel';
import { computeAnalytics, type CampaignAnalytics } from '../../domain/campaign/analytics';
import { Campaign, type CampaignProps, type CampaignTransition } from '../../domain/campaign/campaign';
import { EDITABLE_STATUSES, SLOT_HOLDING_STATUSES, SLOT_TAKING_EVENTS, campaignStatusMachine } from '../../domain/campaign/status';
import { RewardsErrors } from '../../domain/errors';
import { type CampaignFilter, type CampaignRepository, type WriteMeta } from '../../domain/ports';
import { type CampaignId } from '../../domain/types';
import { type InMemoryRewardsStore } from './store';

interface CampaignCursor {
  readonly c: string;
  readonly i: string;
}

function newestFirst(a: CampaignProps, b: CampaignProps): number {
  const diff = b.createdAt.getTime() - a.createdAt.getTime();
  return diff !== 0 ? diff : a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Settings columns only: status and counters are written by transitions and grants, never by edits. */
function withSettings(current: CampaignProps, edited: CampaignProps, meta: WriteMeta): CampaignProps {
  return {
    ...current,
    name: edited.name,
    description: edited.description,
    terms: edited.terms,
    jurisdiction: edited.jurisdiction,
    schedule: edited.schedule,
    budget: edited.budget,
    issuanceCap: edited.issuanceCap,
    perCustomerLimit: edited.perCustomerLimit,
    perDayLimit: edited.perDayLimit,
    eligibility: edited.eligibility,
    stacking: edited.stacking,
    priority: edited.priority,
    rules: edited.rules,
    rulesVersion: edited.rulesVersion,
    accountingTreatment: edited.accountingTreatment,
    onRefund: edited.onRefund,
    noPurchaseRoute: edited.noPurchaseRoute,
    version: current.version + 1,
    updatedAt: meta.at,
    updatedBy: meta.actorId,
  };
}

export class InMemoryCampaignRepository implements CampaignRepository {
  constructor(
    private readonly store: InMemoryRewardsStore,
    private readonly entitlements: EntitlementService,
  ) {}

  insert(campaign: Campaign, meta: WriteMeta): AsyncResult<Campaign> {
    const props = { ...campaign.snapshot(), version: 1, createdAt: meta.at, updatedAt: meta.at, createdBy: meta.actorId, updatedBy: meta.actorId };
    if (this.store.campaigns.has(props.id)) return Promise.resolve(err(CommonErrors.Conflict({ campaignId: props.id })));
    this.store.campaigns.set(props.id, props);
    return Promise.resolve(ok(Campaign.rehydrate(props)));
  }

  update(campaign: Campaign, expectedVersion: number, meta: WriteMeta): AsyncResult<Campaign> {
    const current = this.store.campaigns.get(campaign.id);
    const edited = campaign.snapshot();
    if (current?.organizationId !== edited.organizationId) {
      return Promise.resolve(err(RewardsErrors.CampaignNotFound({ campaignId: campaign.id })));
    }
    if (current.version !== expectedVersion) {
      return Promise.resolve(err(CommonErrors.Conflict({ record: 'campaign', actual: current.version, expected: expectedVersion })));
    }
    if (!EDITABLE_STATUSES.includes(current.status)) {
      return Promise.resolve(err(RewardsErrors.CampaignNotEditable({ status: current.status })));
    }
    const next = withSettings(current, edited, meta);
    this.store.campaigns.set(next.id, next);
    return Promise.resolve(ok(Campaign.rehydrate(next)));
  }

  findById(organizationId: OrganizationId, id: CampaignId): AsyncResult<Campaign | null> {
    const props = this.store.campaigns.get(id);
    return Promise.resolve(ok(props?.organizationId === organizationId ? Campaign.rehydrate(props) : null));
  }

  list(organizationId: OrganizationId, filter: CampaignFilter, page: PageRequest): AsyncResult<Page<Campaign>> {
    const cursor = page.cursor ? decodeCursor<CampaignCursor>(page.cursor) : null;
    const search = filter.search?.toLowerCase();
    const rows = [...this.store.campaigns.values()]
      .filter((c) => c.organizationId === organizationId)
      .filter((c) => filter.status === undefined || c.status === filter.status)
      .filter((c) => search === undefined || c.name.toLowerCase().includes(search))
      .sort(newestFirst)
      .filter((c) => {
        if (cursor === null) return true;
        const t = new Date(cursor.c).getTime();
        return c.createdAt.getTime() < t || (c.createdAt.getTime() === t && c.id < cursor.i);
      })
      .slice(0, page.limit + 1);
    const result = pageFromRows(rows, page.limit, (c) => encodeCursor({ c: c.createdAt.toISOString(), i: c.id }));
    return Promise.resolve(ok({ items: result.items.map((p) => Campaign.rehydrate(p)), nextCursor: result.nextCursor }));
  }

  listActive(organizationId: OrganizationId): AsyncResult<readonly Campaign[]> {
    const rows = [...this.store.campaigns.values()]
      .filter((c) => c.organizationId === organizationId && c.status === 'active')
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    return Promise.resolve(ok(rows.map((p) => Campaign.rehydrate(p))));
  }

  listDue(now: Date, limit: number): AsyncResult<readonly Campaign[]> {
    const due = [...this.store.campaigns.values()]
      .map((p) => Campaign.rehydrate(p))
      .filter((c) => c.dueTransition(now) !== null)
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, limit);
    return Promise.resolve(ok(due));
  }

  async transition(
    campaign: Campaign,
    transition: CampaignTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Campaign> {
    const edited = campaign.snapshot();
    const status = SLOT_TAKING_EVENTS.includes(transition.event)
      ? await this.entitlements.limit(edited.organizationId, 'active_campaigns')
      : null;
    const current = this.store.campaigns.get(campaign.id);
    if (current?.organizationId !== edited.organizationId) {
      return err(RewardsErrors.CampaignNotFound({ campaignId: campaign.id }));
    }
    if (current.version !== expectedVersion) {
      return err(CommonErrors.Conflict({ record: 'campaign', actual: current.version, expected: expectedVersion }));
    }
    const next = campaignStatusMachine.transition(current.status, transition.event);
    if (!next.ok) return next;
    if (status !== null && status.limit !== null) {
      const used = this.slotHolders(current.organizationId, current.id);
      if (used + 1 > status.limit) {
        return err(CommonErrors.LimitExceeded({ limit: 'active_campaigns', max: status.limit, used }));
      }
    }
    const saved: CampaignProps = {
      ...current,
      status: next.value,
      activatedAt: edited.activatedAt,
      endedAt: edited.endedAt,
      endedReason: edited.endedReason,
      version: current.version + 1,
      updatedAt: meta.at,
      updatedBy: meta.actorId,
    };
    this.store.campaigns.set(saved.id, saved);
    await this.store.emit(transition.events, meta, saved.organizationId);
    return ok(Campaign.rehydrate(saved));
  }

  countSlotHolders(organizationId: OrganizationId, excludeId: CampaignId | null): AsyncResult<number> {
    return Promise.resolve(ok(this.slotHolders(organizationId, excludeId)));
  }

  analytics(organizationId: OrganizationId, campaignId: CampaignId): AsyncResult<CampaignAnalytics> {
    const campaign = this.store.campaigns.get(campaignId);
    if (campaign?.organizationId !== organizationId) {
      return Promise.resolve(err(RewardsErrors.CampaignNotFound({ campaignId })));
    }
    const vouchers = [...this.store.vouchers.values()].filter((v) => v.campaignId === campaignId);
    const uses = this.store.couponRedemptions.filter((r) => r.campaignId === campaignId);
    const invoiceIds = new Set([
      ...vouchers.map((v) => v.redeemedInvoiceId).filter((id) => id !== null),
      ...uses.map((u) => u.invoiceId),
    ]);
    const invoiceTotals = new Map<string, Money>();
    for (const id of invoiceIds) {
      const purchase = this.store.purchases.get(id);
      if (purchase) invoiceTotals.set(id, purchase.total);
    }
    return Promise.resolve(
      ok(
        computeAnalytics({
          campaignId,
          currency: campaign.currency,
          vouchers,
          couponUses: uses.map((u) => ({ discount: u.discount, invoiceId: u.invoiceId, branchId: u.branchId })),
          approvedClaims: [...this.store.claims.values()].filter(
            (c) => c.campaignId === campaignId && (c.status === 'approved' || c.status === 'auto_matched'),
          ).length,
          awards: this.store.grants.filter((g) => g.campaignId === campaignId && g.position === 0).map((g) => ({ newCustomer: g.newCustomer })),
          invoiceTotals,
        }),
      ),
    );
  }

  private slotHolders(organizationId: string, excludeId: string | null): number {
    return [...this.store.campaigns.values()].filter(
      (c) => c.organizationId === organizationId && c.id !== excludeId && SLOT_HOLDING_STATUSES.includes(c.status),
    ).length;
  }
}

