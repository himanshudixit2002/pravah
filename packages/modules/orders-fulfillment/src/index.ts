/**
 * @pravah/orders-fulfillment public API. Other modules import only from this file (contract suites
 * ship separately through `@pravah/orders-fulfillment/testing`, for tests only).
 *
 * Storefront orders (enquiry, pay at the store or on delivery, pay online), the explicit order
 * lifecycle, deliveries by own staff or courier with proof of delivery (photo or OTP), returns,
 * delivery slots and service areas, and the links to inventory, sales and payments.
 */
export const MODULE_NAME = 'orders-fulfillment' as const;

// Domain: vocabulary, errors, rules
export * from './domain/types';
export { OrderErrors, type OrderErrorCode } from './domain/errors';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export { EventCollector, pendingEvent, type PendingEvent } from './domain/pending-event';
export {
  CANCELLABLE_BY,
  OPEN_STATUSES,
  actionFor,
  canCancel,
  checkTransition,
  isOpen,
  orderStatusMachine,
  type TransitionContext,
} from './domain/order-status';
export {
  PINCODE_PATTERN,
  STATE_CODE_PATTERN,
  createDeliveryAddress,
  type DeliveryAddress,
  type DeliveryAddressInput,
} from './domain/address';
export {
  ISO_DATE_PATTERN,
  TIME_PATTERN,
  WEEKDAYS,
  addDays,
  daysBetween,
  isIsoDate,
  isValidTimezone,
  localDateTime,
  minutesOf,
  timeOf,
  weekdayOf,
  type LocalDateTime,
  type Weekday,
} from './domain/local-time';
export {
  DEFAULT_SLOT_SETTINGS,
  SLOT_MINUTES,
  checkSlot,
  offeredSlots,
  slotKey,
  validateSlotSettings,
  type DeliverySlot,
  type OfferedSlot,
  type SlotSettings,
  type SlotWindow,
} from './domain/delivery-slot';
export {
  SERVICE_AREA_KINDS,
  checkServiceArea,
  haversineKm,
  type ServiceArea,
  type ServiceAreaKind,
  type ServiceAreaVerdict,
  type ServiceRadius,
} from './domain/service-area';
export {
  computeTotals,
  deliveryFeeFor,
  effectiveUnitPrice,
  extend,
  itemsTotal,
  lineDisplayName,
  priceChanges,
  priceLine,
  type DeliveryCharges,
  type LineSnapshot,
  type OrderTotals,
  type PriceChange,
  type PriceTier,
  type PricedLine,
} from './domain/pricing';
export {
  isHttpsUrl,
  newFulfilment,
  validateCourierDetails,
  type CourierDetails,
  type DeliveryOtpState,
  type Fulfilment,
  type ProofOfDelivery,
} from './domain/fulfilment';
export {
  generateDeliveryOtp,
  isOtpShaped,
  judgeOtp,
  otpExpiry,
  otpHashInput,
  type OtpVerdict,
  type StoredOtp,
} from './domain/delivery-otp';
export {
  applySettingsPatch,
  defaultOrderSettings,
  type OrderSettings,
  type OrderSettingsPatch,
} from './domain/settings';
export {
  ORDERING_MODES,
  allowedPaymentModes,
  checkCheckout,
  radiusFrom,
  type OrderingMode,
  type StorefrontOrdering,
} from './domain/storefront';
export { fiscalYearOf, orderNumber } from './domain/numbering';
export {
  buildOrderDraft,
  type CatalogItem,
  type CheckoutRequest,
  type DraftContext,
  type DraftLineRequest,
  type OrderDraft,
} from './domain/order-draft';
export {
  Order,
  proofWindow,
  type CapturedPayment,
  type OrderLine,
  type OrderProps,
  type OrderTimestamps,
  type PlacementIdentity,
  type StatusChange,
} from './domain/order';
export { orderPlacedEvent, proofCapturedEvent, statusChangedEvent } from './domain/order-events';
export { historyForChange } from './domain/order-history';
export {
  ReturnRequest,
  refundShare,
  returnStatusMachine,
  type NewReturnRequest,
  type ReturnAction,
  type ReturnLine,
  type ReturnLineRequest,
  type ReturnRequestProps,
} from './domain/return-request';
export { stockEffectOf, type StockEffect } from './domain/stock-effects';
export {
  SYSTEM_ACTOR,
  customerTimeline,
  historyDraft,
  sortTimeline,
  type Actor,
  type HistoryDraft,
  type HistoryEntry,
} from './domain/timeline';
export type * from './domain/ports';
export * from './domain/testing/fixtures';

// Contracts
export * from './contracts';

// Application
export { PERMISSIONS, type OrdersFulfillmentDeps } from './application/deps';
export {
  businessActor,
  checkVersion,
  customerActor,
  loadOrder,
  loadOwnOrder,
  requireMember,
  systemMeta,
  writeMeta,
} from './application/access';
export {
  moneyDto,
  toCustomerOrderDto,
  toLineDto,
  toOrderDto,
  toReturnDto,
  toSettingsDto,
  toTimelineEntryDto,
} from './application/dto';
export { parseInput } from './application/validate';
export { ensureInvoice, invoiceDue, tryInvoice } from './application/follow-ups';
export { StorefrontServiceAreaChecker } from './application/storefront-service-area';
export { createOrdersFulfillmentModule, type OrdersFulfillmentModule } from './application/module';
export { PlaceOrderUseCase, type PlaceOrderOutput } from './application/place-order';
export { ConfirmOrderUseCase } from './application/confirm-order';
export { PackOrderUseCase } from './application/pack-order';
export { ShipOrderUseCase } from './application/ship-order';
export { StartDeliveryUseCase } from './application/start-delivery';
export { ResendDeliveryOtpUseCase } from './application/resend-delivery-otp';
export { CaptureProofOfDeliveryUseCase } from './application/capture-proof-of-delivery';
export { MarkDeliveredUseCase } from './application/mark-delivered';
export { CancelOrderUseCase } from './application/cancel-order';
export { AddOrderNoteUseCase } from './application/add-order-note';
export { RequestReturnUseCase } from './application/request-return';
export { ApproveReturnUseCase } from './application/approve-return';
export { RejectReturnUseCase } from './application/reject-return';
export { CompleteReturnUseCase } from './application/complete-return';
export { UpdateOrderSettingsUseCase } from './application/update-order-settings';
export {
  CancelStaleUnpaidOrdersUseCase,
  type StaleUnpaidOutcome,
} from './application/cancel-stale-unpaid-orders';
export { ListOrdersQuery } from './application/queries/list-orders';
export { GetOrderQuery } from './application/queries/get-order';
export { GetOrderTimelineQuery } from './application/queries/get-order-timeline';
export { ListMyOrdersQuery } from './application/queries/list-my-orders';
export { TrackOrderQuery } from './application/queries/track-order';
export { QuoteCartQuery } from './application/queries/quote-cart';
export { ListDeliverySlotsQuery } from './application/queries/list-delivery-slots';
export { CheckServiceAreaQuery } from './application/queries/check-service-area';
export { ListReturnsQuery } from './application/queries/list-returns';
export { GetOrderSettingsQuery } from './application/queries/get-order-settings';
export { paymentCapturedHandler } from './application/handlers/payment-captured';
export { paymentFailedHandler } from './application/handlers/payment-failed';
export { paymentRefundedHandler } from './application/handlers/payment-refunded';
export { invoiceIssuedHandler } from './application/handlers/invoice-issued';
export { customerMergedHandler } from './application/handlers/customer-merged';
export { orderFollowUpsHandler } from './application/handlers/order-follow-ups';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported
// here: importing this entry point must never load Vitest at runtime (ADR-0085).
export {
  createInMemoryOrdersFulfillment,
  type InMemoryOrdersFulfillment,
  type InMemoryOrdersFulfillmentOptions,
} from './infrastructure/in-memory-factory';
export {
  InMemoryOrdersStore,
  type InMemoryContext,
  type OrganizationRef,
} from './infrastructure/in-memory/store';
export { InMemoryOrderRepository } from './infrastructure/in-memory/order-repository';
export { InMemoryReturnRepository } from './infrastructure/in-memory/return-repository';
export { InMemoryOrderSettingsRepository } from './infrastructure/in-memory/settings-repository';
export {
  InMemoryOrderCatalog,
  InMemoryStockAvailability,
  InMemoryStorefrontOrderingSource,
} from './infrastructure/in-memory/sources';
export {
  RecordingStockReservations,
  type ReservationState,
} from './infrastructure/in-memory/stock-reservations';
export {
  ManualCourier,
  KNOWN_COURIER_TRACKING,
  trackingUrlFor,
} from './infrastructure/mocks/manual-courier';
export { MockDeliveryOtpSender } from './infrastructure/mocks/delivery-otp-sender';
export { MockOrderInvoicing } from './infrastructure/mocks/order-invoicing';
export { MockPaymentRefunds } from './infrastructure/mocks/payment-refunds';
export { WebCryptoOtpHasher, utf8Bytes } from './infrastructure/otp-hasher';
export {
  CatalogOrderCatalog,
  toLineSnapshot,
} from './infrastructure/integrations/catalog-order-catalog';
export { InventoryStockReservations } from './infrastructure/integrations/inventory-stock-reservations';
export { decodeKeyset, encodeKeyset, type KeysetCursor } from './infrastructure/cursor';
export * from './infrastructure/supabase';
export {
  createSupabaseOrdersFulfillment,
  createSupabaseOrdersFulfillmentDeps,
  type SupabaseOrdersFulfillmentOptions,
} from './infrastructure/supabase-factory';
export {
  createOrdersTestKit,
  type ContextOptions,
  type OrdersTestKit,
} from './infrastructure/test-kit';
