import { type BranchId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type LocalDate } from './local-date';
import { emptyMeasures, type SalesMeasures } from './measures';
import { supersedes } from './precedence';

/** The order lifecycle as orders-fulfillment publishes it, in lifecycle order (the tie-break rank). */
export const ORDER_STATUSES = [
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'returned',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Orders that still need the business to act: they feed "tasks and alerts". */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = [
  'placed',
  'confirmed',
  'packed',
  'shipped',
  'out_for_delivery',
];

export function orderStatusRank(status: OrderStatus): number {
  return ORDER_STATUSES.indexOf(status);
}

/** Learnt from `OrderPlaced`: where and for how much the order was placed. */
export interface OrderPlacement {
  readonly branchId: BranchId | null;
  readonly day: LocalDate;
  readonly total: bigint;
  readonly currency: string;
}

export interface OrderChange {
  readonly organizationId: OrganizationId;
  readonly orderId: string;
  readonly customerId: CustomerId;
  readonly status: OrderStatus;
  readonly at: Date;
  readonly placement: OrderPlacement | null;
}

export interface OrderState {
  readonly organizationId: OrganizationId;
  readonly orderId: string;
  readonly customerId: CustomerId;
  readonly placement: OrderPlacement | null;
  readonly status: OrderStatus;
  readonly statusAt: Date;
}

export interface OrderTransition {
  readonly next: OrderState;
  /** True the first time the placement is learnt: counts the order once and re-attributes refunds. */
  readonly placementLearnt: boolean;
}

/** Merges a change into the order's state; any delivery order gives the same result. */
export function applyOrderChange(state: OrderState | null, change: OrderChange): OrderTransition {
  const placementLearnt = change.placement !== null && (state?.placement ?? null) === null;
  const statusWins =
    state === null ||
    supersedes(
      { at: change.at, rank: orderStatusRank(change.status) },
      { at: state.statusAt, rank: orderStatusRank(state.status) },
    );
  const base = state ?? {
    organizationId: change.organizationId,
    orderId: change.orderId,
    customerId: change.customerId,
    placement: null,
    status: change.status,
    statusAt: change.at,
  };
  return {
    next: {
      ...base,
      placement: base.placement ?? change.placement,
      status: statusWins ? change.status : base.status,
      statusAt: statusWins ? change.at : base.statusAt,
    },
    placementLearnt,
  };
}

export function isOpenOrder(state: OrderState): boolean {
  return OPEN_ORDER_STATUSES.includes(state.status);
}

/** A placed order counts once on its placement day, whatever happens to it later. */
export function orderPlacementMeasures(placement: OrderPlacement): SalesMeasures {
  return { ...emptyMeasures(), orderCount: 1, orderValue: placement.total };
}
