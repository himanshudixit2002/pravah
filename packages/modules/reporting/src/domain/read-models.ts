import { type BranchId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type KpiSeriesPoint, type KpiTotals } from './kpi';
import { type LocalDate } from './local-date';
import { type SalesMeasures } from './measures';
import { type DayRange } from './period';

/**
 * Which rows a dashboard query covers. `organization`: every branch, the rows without a branch,
 * and the organization-level metrics (costs, balances, customers). `branches`: a branch filter, or
 * a member restricted to some branches; organization-level metrics are not shown.
 */
export type BranchScope =
  | { readonly kind: 'organization' }
  | {
      readonly kind: 'branches';
      readonly branchIds: readonly BranchId[];
      /** Rows without a branch (an invoice issued without one) stay visible to restricted members. */
      readonly includeUnassigned: boolean;
    };

export const ORGANIZATION_SCOPE: BranchScope = { kind: 'organization' };

export function branchScopeIncludes(
  scope: BranchScope,
  branchId: BranchId | string | null,
): boolean {
  if (scope.kind === 'organization') return true;
  if (branchId === null) return scope.includeUnassigned;
  return scope.branchIds.includes(branchId as BranchId);
}

export interface KpiTotalsQuery {
  readonly organizationId: OrganizationId;
  readonly scope: BranchScope;
  readonly current: DayRange;
  readonly previous: DayRange;
}

export interface KpiTotalsResult {
  /** The currency of the organization's sales rows (the calendar currency when there are none). */
  readonly currency: string;
  readonly current: KpiTotals;
  readonly previous: KpiTotals;
  readonly series: readonly KpiSeriesPoint[];
}

export const SERIES_GRANULARITIES = ['day', 'week', 'month'] as const;
export type SeriesGranularity = (typeof SERIES_GRANULARITIES)[number];

/** One bucket of the sales trend; `start` is the first day of the bucket. */
export interface SalesSeriesPoint {
  readonly start: LocalDate;
  readonly measures: SalesMeasures;
}

export interface ProductRanking {
  readonly productId: string;
  readonly variantId: string | null;
  readonly label: string;
  readonly unit: string;
  readonly quantityScaled: bigint;
  readonly revenue: bigint;
  readonly currency: string;
}

export interface CustomerRanking {
  readonly customerId: CustomerId;
  readonly invoiceCount: number;
  readonly revenue: bigint;
  readonly currency: string;
}

/** The top rows of a ranking plus the total over every row, for share-of-total. */
export interface Ranking<T> {
  readonly items: readonly T[];
  readonly total: bigint;
}

/** Counts behind "tasks and alerts" (insights are added by the query). */
export interface TaskCounts {
  readonly ordersToConfirm: number;
  readonly ordersToFulfil: number;
  readonly claimsToReview: number;
  readonly lowStockItems: number;
  readonly stockOuts: number;
}

export interface PlatformDay {
  readonly day: LocalDate;
  readonly signups: number;
  readonly newOrgs: number;
  readonly activeOrgs: number;
  readonly invoices: number;
  readonly gmv: bigint;
  readonly campaignsActive: number;
  readonly campaignsActivated: number;
  readonly vouchersIssued: number;
  readonly vouchersRedeemed: number;
  readonly onlinePayments: bigint;
  readonly billingRevenue: bigint;
  /** MRR as last recorded for that day (by a subscription change or the nightly refresh). */
  readonly mrr: bigint;
}

export interface PlatformAnalyticsResult {
  readonly range: DayRange;
  readonly days: readonly PlatformDay[];
  /** Distinct organizations with sales activity anywhere in the range. */
  readonly activeOrganizations: number;
  readonly currentMrr: bigint;
  readonly payingSubscriptions: number;
}
