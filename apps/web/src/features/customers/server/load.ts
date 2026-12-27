import 'server-only';
import {
  PERMISSION_CUSTOMER_EXPORT,
  PERMISSION_CUSTOMER_MANAGE,
  PERMISSION_CUSTOMER_VIEW,
  type Customer360Dto,
  type CustomerListItemDto,
  type DuplicateGroupDto,
  type SegmentDto,
} from '@pravah/customers';
import { hasPermission, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadThrough } from '@/features/sales/common/load';
import { type Loaded } from '@/features/sales/common/pending';
import { getSalesGateway } from '@/features/sales/server/gateway';
import { type InvoiceSummaryView, type PageView } from '@/features/sales/model/types';
import { tenantQuery } from '@/server/query';
import {
  SEGMENT_SAMPLE_SIZE,
  toListCustomersInput,
  type CustomerListParams,
} from '../model/list-params';
import {
  getLoyaltyGateway,
  getRewardsHistoryGateway,
  type LoyaltySummaryView,
  type RewardGrantView,
} from './insights-gateway';

export interface CustomerPermissions {
  readonly view: boolean;
  readonly manage: boolean;
  readonly export: boolean;
}

export function customerPermissions(ctx: ActorContext): CustomerPermissions {
  return {
    view: hasPermission(ctx, PERMISSION_CUSTOMER_VIEW),
    manage: hasPermission(ctx, PERMISSION_CUSTOMER_MANAGE),
    export: hasPermission(ctx, PERMISSION_CUSTOMER_EXPORT),
  };
}

export interface SegmentOption {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly isSystem: boolean;
}

export function toSegmentOption(segment: SegmentDto): SegmentOption {
  return { id: segment.id, key: segment.key, name: segment.name, isSystem: segment.isSystem };
}

export interface CustomersPageData {
  readonly rows: readonly CustomerListItemDto[];
  readonly nextCursor: string | null;
  readonly segments: readonly SegmentOption[];
  /** Set when the list shows one segment: its size (rows hold up to `SEGMENT_SAMPLE_SIZE`). */
  readonly segmentView: { readonly segment: SegmentOption; readonly count: number } | null;
  readonly permissions: CustomerPermissions;
  readonly timeZone: string;
}

/**
 * The customer list: a keyset page of the module's search, or, with a segment chosen, the
 * segment's live size and its first customers (the module evaluates segments in SQL).
 */
export function loadCustomersPage(
  orgSlug: string,
  params: CustomerListParams,
): Promise<CustomersPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }): AsyncResult<CustomersPageData> => {
    const { customers } = container;
    const segments = await customers.queries.listSegments.execute({}, ctx);
    if (!segments.ok) return segments;
    const base = {
      segments: segments.value.map(toSegmentOption),
      permissions: customerPermissions(ctx),
      timeZone: actor.organization.timezone,
    };
    const segment = segments.value.find((candidate) => candidate.id === params.segmentId);
    if (segment) {
      const preview = await customers.useCases.previewSegment.execute(
        { conditions: segment.conditions, sampleSize: SEGMENT_SAMPLE_SIZE },
        ctx,
      );
      if (!preview.ok) return preview;
      return ok({
        ...base,
        rows: preview.value.sample.map((customer) => ({ ...customer, stats: null })),
        nextCursor: null,
        segmentView: { segment: toSegmentOption(segment), count: preview.value.count },
      });
    }
    const page = await customers.queries.listCustomers.execute(toListCustomersInput(params), ctx);
    if (!page.ok) return page;
    return ok({
      ...base,
      rows: page.value.items,
      nextCursor: page.value.nextCursor,
      segmentView: null,
    });
  });
}

export interface Customer360Data {
  readonly profile: Customer360Dto;
  readonly purchases: Loaded<PageView<InvoiceSummaryView>>;
  readonly loyalty: Loaded<LoyaltySummaryView>;
  readonly rewards: Loaded<readonly RewardGrantView[]>;
  readonly permissions: CustomerPermissions;
  readonly canCreateInvoice: boolean;
  /** The customer's statement lives in accounting (party ledger), behind `ledger.view`. */
  readonly canViewLedger: boolean;
  readonly timeZone: string;
}

const RECENT_PURCHASES = 10;
const RECENT_REWARDS = 10;

/** Profile, addresses, stats and segments from customers; purchases, loyalty and rewards beside. */
export function loadCustomer360(orgSlug: string, customerId: string): Promise<Customer360Data> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const [profile, sales, loyaltyGateway, rewardsGateway] = await Promise.all([
      container.customers.queries.getCustomer360.execute({ customerId }, ctx),
      getSalesGateway(),
      getLoyaltyGateway(),
      getRewardsHistoryGateway(),
    ]);
    if (!profile.ok) return profile;
    const [purchases, loyalty, rewards] = await Promise.all([
      loadThrough(sales, () =>
        sales.listInvoices({ customerId, limit: RECENT_PURCHASES }, ctx),
      ),
      loadThrough(loyaltyGateway, () => loyaltyGateway.loyaltySummary({ customerId }, ctx)),
      loadThrough(rewardsGateway, () =>
        rewardsGateway.rewardHistory({ customerId, limit: RECENT_REWARDS }, ctx),
      ),
    ]);
    if (!purchases.ok) return purchases;
    if (!loyalty.ok) return loyalty;
    if (!rewards.ok) return rewards;
    return ok({
      profile: profile.value,
      purchases: purchases.value,
      loyalty: loyalty.value,
      rewards: rewards.value,
      permissions: customerPermissions(ctx),
      canCreateInvoice: hasPermission(ctx, 'invoice.create'),
      canViewLedger: hasPermission(ctx, 'ledger.view'),
      timeZone: actor.organization.timezone,
    });
  });
}

export interface SegmentsPageData {
  readonly segments: readonly SegmentDto[];
  readonly permissions: CustomerPermissions;
}

export function loadSegmentsPage(orgSlug: string): Promise<SegmentsPageData> {
  return tenantQuery(orgSlug, async ({ container, ctx }) => {
    const segments = await container.customers.queries.listSegments.execute({}, ctx);
    if (!segments.ok) return segments;
    return ok({ segments: segments.value, permissions: customerPermissions(ctx) });
  });
}

export interface DuplicatesPageData {
  readonly groups: readonly DuplicateGroupDto[];
  readonly permissions: CustomerPermissions;
  readonly timeZone: string;
}

const DUPLICATE_GROUP_LIMIT = 50;

export function loadDuplicatesPage(orgSlug: string): Promise<DuplicatesPageData> {
  return tenantQuery(orgSlug, async ({ container, actor, ctx }) => {
    const groups = await container.customers.useCases.findDuplicates.execute(
      { limit: DUPLICATE_GROUP_LIMIT },
      ctx,
    );
    if (!groups.ok) return groups;
    return ok({
      groups: groups.value,
      permissions: customerPermissions(ctx),
      timeZone: actor.organization.timezone,
    });
  });
}

/** What the member may do with customers (no data read beyond the member's own context). */
export function loadCustomerPermissions(orgSlug: string): Promise<CustomerPermissions> {
  return tenantQuery(orgSlug, ({ ctx }) => Promise.resolve(ok(customerPermissions(ctx))));
}
