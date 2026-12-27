import { type AnyEventHandler } from '@pravah/events';
import { AcceptQuotationUseCase } from './accept-quotation';
import { AllocateAdvanceUseCase } from './allocate-advance';
import { CancelSalesOrderUseCase } from './cancel-sales-order';
import { CloseCashSessionUseCase } from './close-cash-session';
import { ConfirmSalesOrderUseCase } from './confirm-sales-order';
import { ConvertQuotationToOrderUseCase } from './convert-quotation-to-order';
import { ConvertToInvoiceUseCase } from './convert-to-invoice';
import { CreateChallanUseCase } from './create-challan';
import { CreateDraftInvoiceUseCase } from './create-draft-invoice';
import { CreateInvoiceFromOrderUseCase } from './create-invoice-from-order';
import { CreateProformaUseCase } from './create-proforma';
import { CreateQuotationUseCase } from './create-quotation';
import { CreateRecurringInvoiceUseCase } from './create-recurring-invoice';
import { CreateSalesOrderUseCase } from './create-sales-order';
import { type SalesDeps } from './deps';
import { FulfilSalesOrderUseCase } from './fulfil-sales-order';
import { customerMergedHandler } from './handlers/customer-merged';
import { orderDeliveredHandler, orderPlacedHandler } from './handlers/orders';
import { paymentCapturedHandler } from './handlers/payment-captured';
import { paymentRefundedHandler } from './handlers/payment-refunded';
import { IssueCreditNoteUseCase } from './issue-credit-note';
import { IssueInvoiceUseCase } from './issue-invoice';
import { ApplyLateFeesJob } from './jobs/apply-late-fees';
import { ExpireQuotationsJob } from './jobs/expire-quotations';
import { MarkOverdueInvoicesJob } from './jobs/mark-overdue-invoices';
import { RunRecurringInvoicesJob } from './jobs/run-recurring-invoices';
import { SendPaymentRemindersJob } from './jobs/send-payment-reminders';
import { OpenCashSessionUseCase } from './open-cash-session';
import { PosCheckoutUseCase } from './pos-checkout';
import { BuildUpiIntentQuery } from './queries/build-upi-intent';
import {
  GetChallanQuery,
  GetQuotationQuery,
  GetRecurringInvoiceQuery,
  GetSalesOrderQuery,
  ListChallansQuery,
  ListQuotationsQuery,
  ListRecurringInvoicesQuery,
  ListSalesOrdersQuery,
} from './queries/documents';
import {
  GetInvoiceQuery,
  ListCreditNotesQuery,
  ListInvoicePaymentsQuery,
  ListInvoicesQuery,
  ListMyInvoicesQuery,
} from './queries/invoices';
import { GetInvoiceFactsQuery, GetInvoiceOutstandingQuery, VerifyPurchaseQuery } from './queries/lookups';
import { GetCashSessionQuery, ListCashSessionsQuery, SearchPosProductsQuery } from './queries/pos';
import { GetInvoicePrintModelQuery } from './queries/print-model';
import { BuildQrPayloadQuery, GetInvoiceByQrQuery, VerifyQrPayloadQuery } from './queries/qr';
import { RecordAdvanceUseCase } from './record-advance';
import { RecordPaymentUseCase } from './record-payment';
import { RejectQuotationUseCase } from './reject-quotation';
import { SendQuotationUseCase } from './send-quotation';
import { SetRecurringStatusUseCase } from './set-recurring-status';
import { ShareInvoiceUseCase } from './share-invoice';
import { UpdateChallanStatusUseCase } from './update-challan-status';
import { UpdateDraftInvoiceUseCase } from './update-draft-invoice';
import { UpdateQuotationUseCase } from './update-quotation';
import { VoidInvoiceUseCase } from './void-invoice';
import { WriteOffInvoiceUseCase } from './write-off-invoice';

/** Every use case, query, job and handler of the context, wired to one set of dependencies. */
export function createSalesModule(deps: SalesDeps) {
  return {
    useCases: {
      createDraftInvoice: new CreateDraftInvoiceUseCase(deps),
      updateDraftInvoice: new UpdateDraftInvoiceUseCase(deps),
      issueInvoice: new IssueInvoiceUseCase(deps),
      voidInvoice: new VoidInvoiceUseCase(deps),
      writeOffInvoice: new WriteOffInvoiceUseCase(deps),
      recordPayment: new RecordPaymentUseCase(deps),
      recordAdvance: new RecordAdvanceUseCase(deps),
      allocateAdvance: new AllocateAdvanceUseCase(deps),
      issueCreditNote: new IssueCreditNoteUseCase(deps),
      createProforma: new CreateProformaUseCase(deps),
      convertToInvoice: new ConvertToInvoiceUseCase(deps),
      createInvoiceFromOrder: new CreateInvoiceFromOrderUseCase(deps),
      shareInvoice: new ShareInvoiceUseCase(deps),
      createQuotation: new CreateQuotationUseCase(deps),
      updateQuotation: new UpdateQuotationUseCase(deps),
      sendQuotation: new SendQuotationUseCase(deps),
      acceptQuotation: new AcceptQuotationUseCase(deps),
      rejectQuotation: new RejectQuotationUseCase(deps),
      convertQuotationToOrder: new ConvertQuotationToOrderUseCase(deps),
      createSalesOrder: new CreateSalesOrderUseCase(deps),
      confirmSalesOrder: new ConfirmSalesOrderUseCase(deps),
      fulfilSalesOrder: new FulfilSalesOrderUseCase(deps),
      cancelSalesOrder: new CancelSalesOrderUseCase(deps),
      createChallan: new CreateChallanUseCase(deps),
      updateChallanStatus: new UpdateChallanStatusUseCase(deps),
      createRecurringInvoice: new CreateRecurringInvoiceUseCase(deps),
      setRecurringStatus: new SetRecurringStatusUseCase(deps),
      posCheckout: new PosCheckoutUseCase(deps),
      openCashSession: new OpenCashSessionUseCase(deps),
      closeCashSession: new CloseCashSessionUseCase(deps),
    },
    queries: {
      getInvoice: new GetInvoiceQuery(deps),
      listInvoices: new ListInvoicesQuery(deps),
      listMyInvoices: new ListMyInvoicesQuery(deps),
      listInvoicePayments: new ListInvoicePaymentsQuery(deps),
      listCreditNotes: new ListCreditNotesQuery(deps),
      getInvoicePrintModel: new GetInvoicePrintModelQuery(deps),
      buildQrPayload: new BuildQrPayloadQuery(deps),
      verifyQrPayload: new VerifyQrPayloadQuery(deps),
      getInvoiceByQr: new GetInvoiceByQrQuery(deps),
      buildUpiIntent: new BuildUpiIntentQuery(deps),
      getInvoiceFacts: new GetInvoiceFactsQuery(deps),
      getInvoiceOutstanding: new GetInvoiceOutstandingQuery(deps),
      verifyPurchase: new VerifyPurchaseQuery(deps),
      getQuotation: new GetQuotationQuery(deps),
      listQuotations: new ListQuotationsQuery(deps),
      getSalesOrder: new GetSalesOrderQuery(deps),
      listSalesOrders: new ListSalesOrdersQuery(deps),
      getChallan: new GetChallanQuery(deps),
      listChallans: new ListChallansQuery(deps),
      getRecurringInvoice: new GetRecurringInvoiceQuery(deps),
      listRecurringInvoices: new ListRecurringInvoicesQuery(deps),
      searchPosProducts: new SearchPosProductsQuery(deps),
      getCashSession: new GetCashSessionQuery(deps),
      listCashSessions: new ListCashSessionsQuery(deps),
    },
    jobs: {
      runRecurringInvoices: new RunRecurringInvoicesJob(deps),
      sendPaymentReminders: new SendPaymentRemindersJob(deps),
      markOverdueInvoices: new MarkOverdueInvoicesJob(deps),
      applyLateFees: new ApplyLateFeesJob(deps),
      expireQuotations: new ExpireQuotationsJob(deps),
    },
    /** Subscribers to register with the event dispatcher. */
    handlers: [
      paymentCapturedHandler(deps),
      paymentRefundedHandler(deps),
      orderPlacedHandler(deps),
      orderDeliveredHandler(deps),
      customerMergedHandler(deps),
    ] as readonly AnyEventHandler[],
  };
}

export type SalesModule = ReturnType<typeof createSalesModule>;
