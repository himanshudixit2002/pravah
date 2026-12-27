import { type AnyEventHandler } from '@pravah/events';
import { AddOrderNoteUseCase } from './add-order-note';
import { ApproveReturnUseCase } from './approve-return';
import { CancelOrderUseCase } from './cancel-order';
import { CancelStaleUnpaidOrdersUseCase } from './cancel-stale-unpaid-orders';
import { CaptureProofOfDeliveryUseCase } from './capture-proof-of-delivery';
import { CompleteReturnUseCase } from './complete-return';
import { ConfirmOrderUseCase } from './confirm-order';
import { type OrdersFulfillmentDeps } from './deps';
import { customerMergedHandler } from './handlers/customer-merged';
import { invoiceIssuedHandler } from './handlers/invoice-issued';
import { orderFollowUpsHandler } from './handlers/order-follow-ups';
import { paymentCapturedHandler } from './handlers/payment-captured';
import { paymentFailedHandler } from './handlers/payment-failed';
import { paymentRefundedHandler } from './handlers/payment-refunded';
import { MarkDeliveredUseCase } from './mark-delivered';
import { PackOrderUseCase } from './pack-order';
import { PlaceOrderUseCase } from './place-order';
import { CheckServiceAreaQuery } from './queries/check-service-area';
import { GetOrderQuery } from './queries/get-order';
import { GetOrderSettingsQuery } from './queries/get-order-settings';
import { GetOrderTimelineQuery } from './queries/get-order-timeline';
import { ListDeliverySlotsQuery } from './queries/list-delivery-slots';
import { ListMyOrdersQuery } from './queries/list-my-orders';
import { ListOrdersQuery } from './queries/list-orders';
import { ListReturnsQuery } from './queries/list-returns';
import { QuoteCartQuery } from './queries/quote-cart';
import { TrackOrderQuery } from './queries/track-order';
import { RejectReturnUseCase } from './reject-return';
import { RequestReturnUseCase } from './request-return';
import { ResendDeliveryOtpUseCase } from './resend-delivery-otp';
import { ShipOrderUseCase } from './ship-order';
import { StartDeliveryUseCase } from './start-delivery';
import { UpdateOrderSettingsUseCase } from './update-order-settings';

/** Every use case, query, job and handler of the context, wired to one set of dependencies. */
export interface OrdersFulfillmentModule {
  readonly useCases: {
    readonly placeOrder: PlaceOrderUseCase;
    readonly confirmOrder: ConfirmOrderUseCase;
    readonly packOrder: PackOrderUseCase;
    readonly shipOrder: ShipOrderUseCase;
    readonly startDelivery: StartDeliveryUseCase;
    readonly resendDeliveryOtp: ResendDeliveryOtpUseCase;
    readonly captureProofOfDelivery: CaptureProofOfDeliveryUseCase;
    readonly markDelivered: MarkDeliveredUseCase;
    readonly cancelOrder: CancelOrderUseCase;
    readonly addOrderNote: AddOrderNoteUseCase;
    readonly requestReturn: RequestReturnUseCase;
    readonly approveReturn: ApproveReturnUseCase;
    readonly rejectReturn: RejectReturnUseCase;
    readonly completeReturn: CompleteReturnUseCase;
    readonly updateOrderSettings: UpdateOrderSettingsUseCase;
  };
  readonly queries: {
    readonly listOrders: ListOrdersQuery;
    readonly getOrder: GetOrderQuery;
    readonly getOrderTimeline: GetOrderTimelineQuery;
    readonly listMyOrders: ListMyOrdersQuery;
    readonly trackOrder: TrackOrderQuery;
    readonly quoteCart: QuoteCartQuery;
    readonly listDeliverySlots: ListDeliverySlotsQuery;
    readonly checkServiceArea: CheckServiceAreaQuery;
    readonly listReturns: ListReturnsQuery;
    readonly getOrderSettings: GetOrderSettingsQuery;
  };
  readonly jobs: {
    readonly cancelStaleUnpaidOrders: CancelStaleUnpaidOrdersUseCase;
  };
  /** Subscribers to register with the event dispatcher (the worker runs them as the service). */
  readonly handlers: readonly AnyEventHandler[];
}

export function createOrdersFulfillmentModule(
  deps: OrdersFulfillmentDeps,
): OrdersFulfillmentModule {
  return {
    useCases: {
      placeOrder: new PlaceOrderUseCase(deps),
      confirmOrder: new ConfirmOrderUseCase(deps),
      packOrder: new PackOrderUseCase(deps),
      shipOrder: new ShipOrderUseCase(deps),
      startDelivery: new StartDeliveryUseCase(deps),
      resendDeliveryOtp: new ResendDeliveryOtpUseCase(deps),
      captureProofOfDelivery: new CaptureProofOfDeliveryUseCase(deps),
      markDelivered: new MarkDeliveredUseCase(deps),
      cancelOrder: new CancelOrderUseCase(deps),
      addOrderNote: new AddOrderNoteUseCase(deps),
      requestReturn: new RequestReturnUseCase(deps),
      approveReturn: new ApproveReturnUseCase(deps),
      rejectReturn: new RejectReturnUseCase(deps),
      completeReturn: new CompleteReturnUseCase(deps),
      updateOrderSettings: new UpdateOrderSettingsUseCase(deps),
    },
    queries: {
      listOrders: new ListOrdersQuery(deps),
      getOrder: new GetOrderQuery(deps),
      getOrderTimeline: new GetOrderTimelineQuery(deps),
      listMyOrders: new ListMyOrdersQuery(deps),
      trackOrder: new TrackOrderQuery(deps),
      quoteCart: new QuoteCartQuery(deps),
      listDeliverySlots: new ListDeliverySlotsQuery(deps),
      checkServiceArea: new CheckServiceAreaQuery(deps),
      listReturns: new ListReturnsQuery(deps),
      getOrderSettings: new GetOrderSettingsQuery(deps),
    },
    jobs: {
      cancelStaleUnpaidOrders: new CancelStaleUnpaidOrdersUseCase(deps),
    },
    handlers: [
      paymentCapturedHandler(deps),
      paymentFailedHandler(deps),
      paymentRefundedHandler(deps),
      invoiceIssuedHandler(deps),
      customerMergedHandler(deps),
      orderFollowUpsHandler(deps),
    ],
  };
}
