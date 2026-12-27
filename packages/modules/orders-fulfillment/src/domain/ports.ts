import {
  type AsyncResult,
  type BranchId,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type Quantity,
  type UserId,
} from '@pravah/kernel';
import { type DeliveryAddress } from './address';
import { type CourierDetails, type DeliveryOtpState, type ProofOfDelivery } from './fulfilment';
import { type OtpVerdict } from './delivery-otp';
import { type CapturedPayment, type Order, type StatusChange } from './order';
import { type CatalogItem, type OrderDraft } from './order-draft';
import { type ReturnRequest } from './return-request';
import { type ServiceAreaVerdict } from './service-area';
import { type OrderSettings } from './settings';
import { type StorefrontOrdering } from './storefront';
import { type Actor, type HistoryDraft, type HistoryEntry } from './timeline';
import {
  type CreditNoteId,
  type FulfilmentMethod,
  type InvoiceId,
  type OrderId,
  type OrderStatus,
  type PaymentId,
  type PaymentStatus,
  type ProductId,
  type RefundId,
  type ReturnRequestId,
  type ReturnStatus,
  type VariantId,
} from './types';

/** Who writes and when; SQL takes the actor from the session, the in-memory store from here. */
export interface WriteMeta {
  readonly actor: Actor;
  readonly correlationId: string;
  readonly now: Date;
}

export interface OrderListQuery {
  readonly organizationId: OrganizationId;
  readonly statuses: readonly OrderStatus[] | null;
  readonly paymentStatuses: readonly PaymentStatus[] | null;
  readonly method: FulfilmentMethod | null;
  /** The branches the caller may see (`null`: every branch); orders without a branch stay visible. */
  readonly branchIds: readonly BranchId[] | null;
  readonly customerId: CustomerId | null;
  readonly placedFrom: Date | null;
  readonly placedTo: Date | null;
  /** Matches the order number (case-insensitive substring). */
  readonly search: string | null;
  readonly page: PageRequest;
}

export interface MyOrderListQuery {
  readonly userId: UserId;
  readonly organizationId: OrganizationId | null;
  readonly statuses: readonly OrderStatus[] | null;
  readonly page: PageRequest;
}

/** One row of the customer's purchases hub: the order and which business it is with. */
export interface CustomerOrderRow {
  readonly order: Order;
  readonly businessName: string;
  readonly businessSlug: string;
}

export interface PlaceResult {
  readonly order: Order;
  /** True when the idempotency key was seen before and the first order came back. */
  readonly replayed: boolean;
}

export interface OtpOutcome {
  readonly verdict: OtpVerdict;
  readonly attemptsLeft: number;
  readonly order: Order;
}

/**
 * Orders and their timeline. Every write is a unit of work that appends the events the aggregate
 * collected (ADR-0051): the Supabase adapter through the SQL functions, the in-memory adapter by
 * publishing them. Writes carry the version the change was computed from (`CONFLICT` otherwise).
 */
export interface OrderRepository {
  /**
   * Gives the draft the user's own customer row in that organization (created with source
   * `storefront` on a first order), the next `ORD` number and the default branch when none was
   * chosen; enforces the slot capacity; idempotent per (user, idempotency key).
   */
  place(draft: OrderDraft, meta: WriteMeta): AsyncResult<PlaceResult>;
  findById(organizationId: OrganizationId, id: OrderId): AsyncResult<Order | null>;
  /** The order only if `userId` placed it (customer side). */
  findForUser(userId: UserId, id: OrderId): AsyncResult<Order | null>;
  list(query: OrderListQuery): AsyncResult<Page<Order>>;
  listForUser(query: MyOrderListQuery): AsyncResult<Page<CustomerOrderRow>>;
  /** Every entry, oldest first (business side). */
  history(organizationId: OrganizationId, orderId: OrderId): AsyncResult<HistoryEntry[]>;
  /** Customer-visible entries of the user's own order, oldest first. */
  customerHistory(userId: UserId, orderId: OrderId): AsyncResult<HistoryEntry[]>;
  /**
   * Persists a status change with its history entry and its stock effect (confirm reserves,
   * cancel releases, delivery issues unless an invoice already did): `orders_transition`.
   */
  saveTransition(
    order: Order,
    change: StatusChange,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order>;
  /** Photo proof (`orders_capture_proof`). */
  saveProof(
    order: Order,
    proof: ProofOfDelivery,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Order>;
  /** Compares the candidate with the stored OTP hash; a wrong try is counted and committed. */
  verifyOtp(order: Order, candidateHash: string, meta: WriteMeta): AsyncResult<OtpOutcome>;
  /** Stores a new OTP hash (server-side only, ADR-0077); resets the attempts. */
  issueOtp(
    order: Order,
    otp: { readonly hash: string; readonly state: DeliveryOtpState },
    meta: WriteMeta,
  ): AsyncResult<Order>;
  addHistory(order: Order, entry: HistoryDraft, meta: WriteMeta): AsyncResult<HistoryEntry>;
  /** Worker: marks an order paid without a status change (it was no longer `placed`). */
  recordPayment(order: Order, payment: CapturedPayment, meta: WriteMeta): AsyncResult<Order>;
  /** Worker: adds a refund once per refund id; `duplicate` when it was already counted. */
  recordRefund(
    order: Order,
    refund: { readonly refundId: RefundId; readonly amount: Money },
    meta: WriteMeta,
  ): AsyncResult<'recorded' | 'duplicate'>;
  /** Links the order's invoice; when that invoice issued the stock the reservation is released. */
  linkInvoice(
    order: Order,
    invoiceId: InvoiceId,
    issuedStock: boolean,
    meta: WriteMeta,
  ): AsyncResult<Order>;
  /** Worker (`CustomerMerged`): repoints the losers' orders to the survivor; returns how many. */
  mergeCustomers(
    organizationId: OrganizationId,
    survivorId: CustomerId,
    loserIds: readonly CustomerId[],
  ): AsyncResult<number>;
  /** Live (not cancelled) orders per slot key in a date range, for capacity. */
  slotUsage(
    organizationId: OrganizationId,
    fromDate: string,
    toDate: string,
  ): AsyncResult<ReadonlyMap<string, number>>;
  /** Job: online-payment orders still placed and unpaid since before `placedBefore`. */
  listStaleUnpaid(placedBefore: Date, limit: number): AsyncResult<Order[]>;
}

export interface ReturnListQuery {
  readonly organizationId: OrganizationId;
  readonly statuses: readonly ReturnStatus[] | null;
  readonly page: PageRequest;
}

export interface ReturnRepository {
  /** One open request per order (`orders_request_return`). */
  request(order: Order, request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest>;
  findById(organizationId: OrganizationId, id: ReturnRequestId): AsyncResult<ReturnRequest | null>;
  listForOrder(organizationId: OrganizationId, orderId: OrderId): AsyncResult<ReturnRequest[]>;
  listForUser(userId: UserId, orderId: OrderId): AsyncResult<ReturnRequest[]>;
  list(query: ReturnListQuery): AsyncResult<Page<ReturnRequest>>;
  decide(request: ReturnRequest, meta: WriteMeta): AsyncResult<ReturnRequest>;
  /**
   * Completes the return and moves the order to `returned` in one unit of work; returns stock
   * against the original issue unless the credit note already did (`stockReturnedByCreditNote`).
   */
  complete(
    order: Order,
    request: ReturnRequest,
    change: StatusChange,
    stockReturnedByCreditNote: boolean,
    meta: WriteMeta,
  ): AsyncResult<{ readonly order: Order; readonly request: ReturnRequest }>;
}

export interface OrderSettingsRepository {
  /** The stored settings, or the defaults (version 0) when the business never saved any. */
  get(organizationId: OrganizationId): AsyncResult<OrderSettings>;
  save(settings: OrderSettings, expectedVersion: number): AsyncResult<OrderSettings>;
}

/** Marketplace storefront ordering settings (`null` when the business has no storefront). */
export interface StorefrontOrderingSource {
  get(organizationId: OrganizationId): AsyncResult<StorefrontOrdering | null>;
}

/** What the storefront sells right now, as frozen line snapshots (never cost prices). */
export interface OrderCatalog {
  items(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<CatalogItem[]>;
}

/** Public stock availability per variant (tracked variants only appear when known). */
export interface StockAvailability {
  inStock(
    organizationId: OrganizationId,
    variantIds: readonly VariantId[],
  ): AsyncResult<ReadonlyMap<string, boolean>>;
}

/** The brief's service-area port: pincode/city list or radius from the storefront settings. */
export interface ServiceAreaChecker {
  check(
    organizationId: OrganizationId,
    address: Pick<DeliveryAddress, 'pincode' | 'city' | 'latitude' | 'longitude'>,
  ): AsyncResult<ServiceAreaVerdict>;
}

export interface CourierDispatchRequest {
  readonly organizationId: OrganizationId;
  readonly orderId: OrderId;
  readonly orderNumber: string;
  readonly courierName: string;
  /** The business's own airway bill; integrations would book one instead. */
  readonly trackingNumber: string;
  readonly trackingUrl: string | null;
  readonly address: DeliveryAddress;
}

/**
 * Hands a parcel to a courier. `ManualCourier` records what the business typed and fills the
 * tracking link of known couriers. TODO(later-courier-integrations): booking and tracking adapters
 * for courier APIs implement the same port.
 */
export interface CourierPort {
  dispatch(request: CourierDispatchRequest): AsyncResult<CourierDetails>;
}

export interface DeliveryOtpMessage {
  readonly organizationId: OrganizationId;
  readonly orderId: OrderId;
  readonly orderNumber: string;
  readonly userId: UserId;
  readonly customerId: CustomerId;
  /** Where the code goes besides push: the delivery address phone. */
  readonly phone: string | null;
  readonly code: string;
  readonly expiresAt: Date;
}

/** Sends the delivery OTP to the customer (notifications channels; `MockDeliveryOtpSender`). */
export interface DeliveryOtpSender {
  send(message: DeliveryOtpMessage): AsyncResult<void>;
}

export interface OtpHasher {
  sha256Hex(input: string): Promise<string>;
}

export interface InvoiceOutcome {
  readonly invoiceId: InvoiceId;
  /** True when issuing the invoice took the stock out (then the order's reservation is released). */
  readonly issuedStock: boolean;
}

export interface CreditNoteOutcome {
  readonly creditNoteId: CreditNoteId;
  /** True when the credit note brought the returned stock back itself. */
  readonly returnedStock: boolean;
}

/**
 * The sales side of an order: one invoice per order (raised on delivery, or on confirmation of a
 * paid online order), a credit note per completed return, and a full credit note when an invoiced
 * order is cancelled. All three are idempotent per order or return.
 */
export interface OrderInvoicing {
  invoiceOrder(
    order: Order,
    options: { readonly stockAlreadyIssued: boolean },
  ): AsyncResult<InvoiceOutcome>;
  creditReturn(order: Order, request: ReturnRequest): AsyncResult<CreditNoteOutcome>;
  creditCancellation(order: Order): AsyncResult<CreditNoteOutcome>;
}

/**
 * Which order an invoice was raised for (`InvoiceIssued` carries no source): sales' `source_type =
 * 'order'` in production, the mock invoicing's own record in memory.
 */
export interface InvoiceSourceLookup {
  orderOf(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<OrderId | null>;
}

export interface RefundRequest {
  readonly organizationId: OrganizationId;
  readonly orderId: OrderId;
  readonly paymentId: PaymentId;
  readonly amount: Money;
  readonly reason: string;
  /** Repeating a request with the same key returns the first refund. */
  readonly idempotencyKey: string;
}

/** Refunds through the gateway that took the payment (payments module; mock until wired). */
export interface PaymentRefunds {
  refund(request: RefundRequest): AsyncResult<{ readonly refundId: RefundId }>;
}

export interface StockLine {
  readonly productId: ProductId;
  readonly variantId: VariantId;
  readonly quantity: Quantity;
}

/**
 * The inventory side effects `orders_transition` performs in SQL (`inventory_reserve`, `_release`,
 * `_issue`, `_return`), for the in-memory unit of work. Every call is idempotent per reference.
 */
export interface StockReservations {
  reserve(
    organizationId: OrganizationId,
    orderId: OrderId,
    branchId: BranchId | null,
    lines: readonly StockLine[],
  ): AsyncResult<void>;
  release(organizationId: OrganizationId, orderId: OrderId): AsyncResult<void>;
  issue(
    organizationId: OrganizationId,
    orderId: OrderId,
    branchId: BranchId | null,
  ): AsyncResult<void>;
  /**
   * Brings returned lines back against the order's own issue (`order_return`). Stock an invoice
   * issued comes back only through that invoice's credit note (ADR-0064).
   */
  returnStock(
    organizationId: OrganizationId,
    returnId: ReturnRequestId,
    orderId: OrderId,
    lines: readonly StockLine[],
  ): AsyncResult<void>;
}
