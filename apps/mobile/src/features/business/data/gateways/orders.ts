import { type ActorContext, type AsyncResult, type MoneyJson } from '@pravah/kernel';
import { type Page } from './rewards';

/**
 * What business mode needs from the orders-fulfillment module: the order board, an order's detail
 * and timeline, status updates with notes, assigning delivery and capturing proof of delivery.
 * The vocabulary is the module's own (`domain/types.ts`); its package exports no public API yet,
 * so an adapter maps `ListOrders`, `GetOrder`, the transition use cases and
 * `CaptureProofOfDelivery` onto this interface in `data/services.ts` when it does.
 */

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

export type OrderAction =
  'confirm' | 'pack' | 'ship' | 'start_delivery' | 'deliver' | 'cancel' | 'return';

export type FulfilmentMethod = 'pickup' | 'own_delivery' | 'courier';
export type PaymentMode = 'enquiry' | 'pay_at_store' | 'pay_on_delivery' | 'pay_online';
export type PaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'partially_refunded';

export interface OrderSummaryDto {
  readonly id: string;
  readonly number: string;
  readonly status: OrderStatus;
  readonly customerName: string;
  readonly itemCount: number;
  readonly total: MoneyJson;
  readonly placedAt: string;
  readonly fulfilmentMethod: FulfilmentMethod;
  readonly paymentMode: PaymentMode;
  readonly paymentStatus: PaymentStatus;
}

export interface OrderLineDto {
  readonly id: string;
  readonly name: string;
  readonly quantity: string;
  readonly unit: string;
  readonly total: MoneyJson;
}

export interface TimelineEntryDto {
  readonly id: string;
  readonly kind: 'status' | 'note' | 'payment' | 'proof' | 'return' | 'invoice' | 'refund';
  /** The status reached, for status entries. */
  readonly status: OrderStatus | null;
  readonly note: string | null;
  readonly at: string;
}

export interface FulfilmentDto {
  readonly assigneeName: string | null;
  readonly courierName: string | null;
  readonly trackingNumber: string | null;
  readonly trackingUrl: string | null;
  readonly proofType: 'photo' | 'otp' | null;
  readonly proofAt: string | null;
}

export interface OrderDetailDto extends OrderSummaryDto {
  readonly customerPhone: string | null;
  readonly lines: readonly OrderLineDto[];
  readonly deliveryAddress: string | null;
  readonly deliverySlot: string | null;
  readonly notes: string | null;
  readonly fulfilment: FulfilmentDto;
  readonly timeline: readonly TimelineEntryDto[];
}

/** One status update; delivery orders reach `delivered` through `captureProof` instead. */
export type TransitionInput =
  | {
      readonly action: 'confirm' | 'pack' | 'cancel' | 'return' | 'deliver';
      readonly note: string | null;
    }
  | {
      readonly action: 'ship';
      readonly courierName: string;
      readonly trackingNumber: string | null;
      readonly trackingUrl: string | null;
      readonly note: string | null;
    }
  | {
      readonly action: 'start_delivery';
      /** Own staff; null when a courier's last mile is recorded. */
      readonly assigneeUserId: string | null;
      readonly note: string | null;
    };

export type ProofInput =
  | { readonly kind: 'photo'; readonly localUri: string; readonly mimeType: string }
  | { readonly kind: 'otp'; readonly code: string };

export interface StaffMemberDto {
  readonly userId: string;
  readonly name: string;
}

export interface OrdersGateway {
  listOrders(
    input: { readonly statuses: readonly OrderStatus[]; readonly cursor: string | null },
    ctx: ActorContext,
  ): AsyncResult<Page<OrderSummaryDto>>;
  getOrder(orderId: string, ctx: ActorContext): AsyncResult<OrderDetailDto>;
  transition(
    orderId: string,
    input: TransitionInput,
    ctx: ActorContext,
  ): AsyncResult<OrderDetailDto>;
  addNote(orderId: string, note: string, ctx: ActorContext): AsyncResult<OrderDetailDto>;
  /** Records the photo or the customer's OTP and marks the order delivered. */
  captureProof(orderId: string, proof: ProofInput, ctx: ActorContext): AsyncResult<OrderDetailDto>;
  listDeliveryStaff(ctx: ActorContext): AsyncResult<readonly StaffMemberDto[]>;
}

/** The table whose changes refresh the board (Supabase Realtime under RLS). */
export const ORDERS_TABLE = 'orders';
