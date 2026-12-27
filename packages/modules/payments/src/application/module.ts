import { type AnyEventHandler } from '@pravah/events';
import { systemClock, type Clock } from '@pravah/kernel';
import {
  CancelBillingAutopayUseCase,
  GetBillingAutopayQuery,
  StartBillingAutopayUseCase,
} from './billing-autopay';
import { BuildUpiQrUseCase } from './build-upi-qr';
import { CancelPaymentLinkUseCase } from './cancel-payment-link';
import { GetCollectionsStatusQuery, UpdateCollectionProfileUseCase } from './collection-settings';
import { CreateInvoicePaymentLinkUseCase } from './create-invoice-payment-link';
import { CreatePaymentOrderUseCase } from './create-payment-order';
import { CreateRouteTransferUseCase } from './create-route-transfer';
import { type PaymentsDeps } from './deps';
import { GetCheckoutDescriptorUseCase } from './get-checkout-descriptor';
import { HandleWebhookUseCase } from './handle-webhook';
import {
  createCancelLinksOnInvoicePaidHandler,
  createCancelLinksOnInvoiceVoidedHandler,
} from './handlers/cancel-links-on-invoice-closed';
import { createFoldMergedCustomersHandler } from './handlers/fold-merged-customers';
import { createRouteTransferHandler } from './handlers/route-transfer-on-captured';
import { GetPaymentQuery } from './queries/get-payment';
import { ListMyPaymentsQuery } from './queries/list-my-payments';
import { ListPaymentLinksQuery } from './queries/list-payment-links';
import { ListPaymentsQuery } from './queries/list-payments';
import { ListSettlementsQuery } from './queries/list-settlements';
import { ListWebhookEventsQuery } from './queries/list-webhook-events';
import { ListMismatchesQuery, ListReconciliationRunsQuery } from './queries/reconciliation-queries';
import { RefundPaymentUseCase } from './refund-payment';
import { ReplayWebhookEventUseCase, RetryParkedWebhooksUseCase } from './retry-parked-webhooks';
import { RunReconciliationUseCase } from './run-reconciliation';
import { SetupCollectionsUseCase } from './setup-collections';
import { SimulateMockPaymentUseCase } from './simulate-mock-payment';

export interface PaymentsUseCases {
  readonly createPaymentOrder: CreatePaymentOrderUseCase;
  readonly getCheckoutDescriptor: GetCheckoutDescriptorUseCase;
  readonly createInvoicePaymentLink: CreateInvoicePaymentLinkUseCase;
  readonly cancelPaymentLink: CancelPaymentLinkUseCase;
  readonly buildUpiQr: BuildUpiQrUseCase;
  readonly handleWebhook: HandleWebhookUseCase;
  readonly retryParkedWebhooks: RetryParkedWebhooksUseCase;
  readonly replayWebhookEvent: ReplayWebhookEventUseCase;
  readonly refundPayment: RefundPaymentUseCase;
  readonly runReconciliation: RunReconciliationUseCase;
  readonly setupCollections: SetupCollectionsUseCase;
  readonly updateCollectionProfile: UpdateCollectionProfileUseCase;
  readonly createRouteTransfer: CreateRouteTransferUseCase;
  readonly startBillingAutopay: StartBillingAutopayUseCase;
  readonly cancelBillingAutopay: CancelBillingAutopayUseCase;
  readonly simulateMockPayment: SimulateMockPaymentUseCase;
}

export interface PaymentsQueries {
  readonly listPayments: ListPaymentsQuery;
  readonly listMyPayments: ListMyPaymentsQuery;
  readonly getPayment: GetPaymentQuery;
  readonly listPaymentLinks: ListPaymentLinksQuery;
  readonly listMismatches: ListMismatchesQuery;
  readonly listReconciliationRuns: ListReconciliationRunsQuery;
  readonly listWebhookEvents: ListWebhookEventsQuery;
  readonly listSettlements: ListSettlementsQuery;
  readonly getCollectionsStatus: GetCollectionsStatusQuery;
  readonly getBillingAutopay: GetBillingAutopayQuery;
}

export interface PaymentsApplication {
  readonly useCases: PaymentsUseCases;
  readonly queries: PaymentsQueries;
  /** Register these with the event worker's dispatcher. */
  readonly handlers: readonly AnyEventHandler[];
}

/** Wires every use case, query and handler over one set of dependencies. */
export function createPaymentsApplication(
  deps: PaymentsDeps,
  clock: Clock = systemClock,
): PaymentsApplication {
  const handleWebhook = new HandleWebhookUseCase(deps);
  const createRouteTransfer = new CreateRouteTransferUseCase(deps);
  return {
    useCases: {
      createPaymentOrder: new CreatePaymentOrderUseCase(deps),
      getCheckoutDescriptor: new GetCheckoutDescriptorUseCase(deps),
      createInvoicePaymentLink: new CreateInvoicePaymentLinkUseCase(deps),
      cancelPaymentLink: new CancelPaymentLinkUseCase(deps),
      buildUpiQr: new BuildUpiQrUseCase(deps),
      handleWebhook,
      retryParkedWebhooks: new RetryParkedWebhooksUseCase(deps),
      replayWebhookEvent: new ReplayWebhookEventUseCase(deps),
      refundPayment: new RefundPaymentUseCase(deps),
      runReconciliation: new RunReconciliationUseCase(deps),
      setupCollections: new SetupCollectionsUseCase(deps),
      updateCollectionProfile: new UpdateCollectionProfileUseCase(deps),
      createRouteTransfer,
      startBillingAutopay: new StartBillingAutopayUseCase(deps),
      cancelBillingAutopay: new CancelBillingAutopayUseCase(deps),
      simulateMockPayment: new SimulateMockPaymentUseCase(deps, handleWebhook),
    },
    queries: {
      listPayments: new ListPaymentsQuery(deps),
      listMyPayments: new ListMyPaymentsQuery(deps),
      getPayment: new GetPaymentQuery(deps),
      listPaymentLinks: new ListPaymentLinksQuery(deps),
      listMismatches: new ListMismatchesQuery(deps),
      listReconciliationRuns: new ListReconciliationRunsQuery(deps),
      listWebhookEvents: new ListWebhookEventsQuery(deps),
      listSettlements: new ListSettlementsQuery(deps),
      getCollectionsStatus: new GetCollectionsStatusQuery(deps),
      getBillingAutopay: new GetBillingAutopayQuery(deps),
    },
    handlers: [
      createRouteTransferHandler({ createTransfer: createRouteTransfer, clock }),
      createFoldMergedCustomersHandler({ payments: deps.payments }),
      createCancelLinksOnInvoicePaidHandler({ payments: deps, clock }),
      createCancelLinksOnInvoiceVoidedHandler({ payments: deps, clock }),
    ],
  };
}
