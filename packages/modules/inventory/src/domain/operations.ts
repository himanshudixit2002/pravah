import {
  type CurrencyCode,
  type Money,
  type OrganizationId,
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { type BatchInput } from './batch';
import { type LowStockAlert } from './low-stock';
import { type StockMovement } from './movement';
import { type Transfer, type ReceiveRequest } from './transfer';
import {
  type AdjustmentKind,
  type BatchId,
  type IssueReferenceType,
  type LocationId,
  type MovementId,
  type ProductId,
  type ReceiptReferenceType,
  type ReservationReferenceType,
  type ReservationStatus,
  type ReturnReferenceType,
  type StockReference,
  type TransferId,
  type VariantId,
} from './types';

/** Who and when, for operations started by a member or by the event worker (actor null). */
export interface OperationMeta {
  readonly actorId: UserId | null;
  readonly correlationId: string;
  readonly causationId: string | null;
  readonly now: Date;
}

/** Names the item a line is about: a variant, or a product meaning its default variant. */
export interface ItemRef {
  readonly variantId: VariantId | null;
  readonly productId: ProductId | null;
}

export interface OutflowLine extends ItemRef {
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
}

export interface InflowLine extends ItemRef {
  readonly quantity: bigint;
  /**
   * Cost per unit in the organization's currency (another currency is refused); null takes the
   * catalog cost price, else zero.
   */
  readonly unitCost: Money | null;
  readonly batchId: BatchId | null;
  readonly batch: BatchInput | null;
  readonly serialNumbers: readonly string[];
}

export interface IssueCommand {
  readonly organizationId: OrganizationId;
  /** Null issues from the organization's default branch. */
  readonly locationId: LocationId | null;
  readonly reference: StockReference<IssueReferenceType>;
  /**
   * Null issues what is reserved (or staged) for the same reference: a storefront order delivered
   * without an invoice. The reservations' location applies when `locationId` is null.
   */
  readonly lines: readonly OutflowLine[] | null;
  /** Can only tighten the organization's policy (see `effectiveAllowNegative`). */
  readonly allowNegative: boolean | null;
}

export interface ReceiveCommand {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId | null;
  readonly reference: StockReference<ReceiptReferenceType>;
  readonly lines: readonly InflowLine[];
  readonly receivedAt: Date | null;
}

export interface AdjustLine extends ItemRef {
  readonly kind: AdjustmentKind;
  /** Exactly one of `delta` (signed) and `counted` (stock take) is set. */
  readonly delta: bigint | null;
  readonly counted: bigint | null;
  /** For units added: cost per unit; null takes the current average (else last or catalog cost). */
  readonly unitCost: Money | null;
  readonly batchId: BatchId | null;
  readonly batch: BatchInput | null;
  readonly serialNumbers: readonly string[];
}

export interface AdjustCommand {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId;
  readonly lines: readonly AdjustLine[];
  readonly reason: string;
  readonly idempotencyKey: string | null;
}

export interface ReserveLine extends ItemRef {
  readonly quantity: bigint;
}

export interface ReserveCommand {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId | null;
  readonly reference: StockReference<ReservationReferenceType>;
  /** Null activates the lines staged for the reference (storefront orders). */
  readonly lines: readonly ReserveLine[] | null;
  readonly allowNegative: boolean | null;
}

/** Records what an order will need, without holding stock yet (from `OrderPlaced`). */
export interface StageReservationCommand {
  readonly organizationId: OrganizationId;
  readonly locationId: LocationId | null;
  readonly reference: StockReference<ReservationReferenceType>;
  readonly lines: readonly ReserveLine[];
}

export interface ReleaseCommand {
  readonly organizationId: OrganizationId;
  readonly reference: StockReference<ReservationReferenceType>;
}

export interface ReturnLine extends ItemRef {
  readonly quantity: bigint;
  readonly serialNumbers: readonly string[];
}

export interface ReturnCommand {
  readonly organizationId: OrganizationId;
  /** Null returns each unit to the location it was issued from. */
  readonly locationId: LocationId | null;
  readonly reference: StockReference<ReturnReferenceType>;
  readonly original: StockReference<IssueReferenceType>;
  /** Null returns everything issued and not yet returned (a voided invoice). */
  readonly lines: readonly ReturnLine[] | null;
}

export interface SetReorderLevelCommand {
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly locationId: LocationId;
  /** Null removes the location override (the catalog's level applies again). */
  readonly reorderLevel: bigint | null;
}

export interface TransferLineInput extends ItemRef {
  readonly quantity: bigint;
  readonly batchId: BatchId | null;
  readonly serialNumbers: readonly string[];
}

export interface CreateTransferCommand {
  readonly organizationId: OrganizationId;
  readonly transferId: TransferId;
  readonly fromLocationId: LocationId;
  readonly toLocationId: LocationId;
  readonly lines: readonly TransferLineInput[];
  readonly notes: string | null;
}

export interface DispatchTransferCommand {
  readonly organizationId: OrganizationId;
  readonly transferId: TransferId;
  readonly expectedVersion: number | null;
}

export interface ReceiveTransferCommand {
  readonly organizationId: OrganizationId;
  readonly transferId: TransferId;
  /** Idempotency key of this receipt: a retry with the same id changes nothing. */
  readonly receiptId: string;
  readonly lines: readonly ReceiveRequest[] | null;
  readonly expectedVersion: number | null;
}

export interface CancelTransferCommand {
  readonly organizationId: OrganizationId;
  readonly transferId: TransferId;
  readonly reason: string | null;
  readonly expectedVersion: number | null;
}

/** Part of a line that left (or came back) from one batch, with the movement that recorded it. */
export interface MovedAllocation {
  readonly batchId: BatchId | null;
  readonly quantity: bigint;
  readonly totalCost: bigint;
  readonly movementId: MovementId;
}

export interface IssuedLine {
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  /** False for services and variants that do not track stock: nothing moved. */
  readonly tracked: boolean;
  readonly unitCost: bigint;
  readonly totalCost: bigint;
  readonly allocations: readonly MovedAllocation[];
}

export interface IssueOutcome {
  readonly organizationId: OrganizationId;
  readonly reference: StockReference<IssueReferenceType>;
  readonly locationId: LocationId;
  /** True when the reference was issued before: nothing changed, no event. */
  readonly replayed: boolean;
  readonly currency: CurrencyCode;
  readonly lines: readonly IssuedLine[];
  readonly totalCost: bigint;
  /** Low-stock alerts this operation opened (one `StockLow` each). */
  readonly alerts: readonly LowStockAlert[];
}

export interface ReceivedLine {
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  readonly tracked: boolean;
  readonly unitCost: bigint;
  readonly totalCost: bigint;
  readonly batchId: BatchId | null;
  readonly movementId: MovementId | null;
}

export interface ReceiveOutcome {
  readonly organizationId: OrganizationId;
  readonly reference: StockReference<ReceiptReferenceType>;
  readonly locationId: LocationId;
  readonly replayed: boolean;
  readonly currency: CurrencyCode;
  readonly lines: readonly ReceivedLine[];
  readonly totalCost: bigint;
}

export interface AdjustOutcome {
  readonly organizationId: OrganizationId;
  readonly adjustmentId: string;
  readonly locationId: LocationId;
  readonly replayed: boolean;
  readonly reason: string;
  readonly movements: readonly StockMovement[];
  readonly alerts: readonly LowStockAlert[];
}

export interface ReservationLine {
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly locationId: LocationId;
  readonly unit: UnitCode;
  readonly quantity: bigint;
  readonly status: ReservationStatus;
}

export interface ReservationOutcome {
  readonly organizationId: OrganizationId;
  readonly reference: StockReference<ReservationReferenceType>;
  /** True when the call changed nothing (already reserved, released or staged). */
  readonly replayed: boolean;
  readonly lines: readonly ReservationLine[];
}

export interface ReturnedLine {
  readonly variantId: VariantId;
  readonly productId: ProductId;
  readonly unit: UnitCode;
  readonly locationId: LocationId;
  readonly quantity: bigint;
  readonly unitCost: bigint;
  readonly totalCost: bigint;
  readonly allocations: readonly MovedAllocation[];
}

export interface ReturnOutcome {
  readonly organizationId: OrganizationId;
  readonly reference: StockReference<ReturnReferenceType>;
  readonly original: StockReference<IssueReferenceType>;
  readonly replayed: boolean;
  readonly currency: CurrencyCode;
  readonly lines: readonly ReturnedLine[];
  readonly totalCost: bigint;
}

export interface TransferOutcome {
  readonly transfer: Transfer;
  readonly replayed: boolean;
  /** Alerts opened at the source by a dispatch. */
  readonly alerts: readonly LowStockAlert[];
}

export interface LowStockCheckOutcome {
  readonly opened: readonly LowStockAlert[];
  readonly cleared: number;
}
