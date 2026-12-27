import 'server-only';
import { type ActorContext, type AsyncResult } from '@pravah/kernel';
import { notConnected, type Gateway } from '../common/pending';
import {
  type ConvertToInvoiceInput,
  type CreateChallanInput,
  type DocumentContentInput,
  type DocumentRef,
  type DraftInvoiceInput,
  type InvoiceRef,
  type IssueCreditNoteInput,
  type IssueInvoiceInput,
  type ListInvoicesInput,
  type PageInput,
  type QuotationAction,
  type QuotationInput,
  type RecordPaymentInput,
  type RecurringInvoiceInput,
  type RejectQuotationInput,
  type SalesOrderAction,
  type CancelSalesOrderInput,
  type SetRecurringStatusInput,
  type ShareInvoiceInput,
  type UpdateDraftInvoiceInput,
  type UpdateQuotationInput,
  type VoidInvoiceInput,
} from '../model/inputs';
import {
  type CashSessionView,
  type CloseCashSessionInput,
  type OpenCashSessionInput,
  type PosCheckoutInput,
  type PosReceiptView,
} from '../model/pos-types';
import { type InvoicePrintView } from '../model/print-model';
import {
  type ChallanView,
  type CreditNoteView,
  type InvoiceSummaryView,
  type InvoiceView,
  type PageView,
  type PaymentView,
  type QrPayloadView,
  type QuotationView,
  type RecurringInvoiceView,
  type SalesOrderView,
  type UpiIntentView,
} from '../model/types';

type Call<I, O> = (input: I, ctx: ActorContext) => AsyncResult<O>;

/**
 * Everything the sales, POS and customer surfaces ask of the sales module, one method per use case
 * or query with the module's input and output shapes. This is the only seam that changes when
 * `@pravah/sales` is wired into the composition root: `getSalesGateway` then returns an adapter
 * over `container.sales` (a pass-through, the view models mirror the DTOs) and every page,
 * action and test keeps working unchanged.
 */
export interface SalesGateway extends Gateway {
  readonly module: 'sales';
  readonly listInvoices: Call<ListInvoicesInput, PageView<InvoiceSummaryView>>;
  readonly getInvoice: Call<InvoiceRef, InvoiceView>;
  readonly listInvoicePayments: Call<InvoiceRef, readonly PaymentView[]>;
  readonly listInvoiceCreditNotes: Call<InvoiceRef, readonly CreditNoteView[]>;
  readonly createDraftInvoice: Call<DraftInvoiceInput, InvoiceView>;
  readonly updateDraftInvoice: Call<UpdateDraftInvoiceInput, InvoiceView>;
  readonly issueInvoice: Call<IssueInvoiceInput, InvoiceView>;
  readonly voidInvoice: Call<VoidInvoiceInput, InvoiceView>;
  readonly recordPayment: Call<
    RecordPaymentInput,
    { readonly payment: PaymentView; readonly invoice: InvoiceView }
  >;
  readonly issueCreditNote: Call<IssueCreditNoteInput, CreditNoteView>;
  readonly shareInvoice: Call<ShareInvoiceInput, { readonly messageId: string }>;
  readonly getQrPayload: Call<InvoiceRef, QrPayloadView>;
  readonly buildUpiIntent: Call<
    InvoiceRef & { readonly payeeVpa: string; readonly payeeName: string },
    UpiIntentView
  >;
  readonly getPrintModel: Call<InvoiceRef, InvoicePrintView>;
  readonly createProforma: Call<DraftInvoiceInput, InvoiceView>;
  readonly convertToInvoice: Call<ConvertToInvoiceInput, InvoiceView>;
  readonly createChallan: Call<CreateChallanInput, ChallanView>;
  /** Credit notes across the organization, newest first. */
  readonly listCreditNotes: Call<PageInput, PageView<CreditNoteView>>;
  readonly listQuotations: Call<PageInput, PageView<QuotationView>>;
  readonly getQuotation: Call<DocumentRef, QuotationView>;
  readonly createQuotation: Call<QuotationInput, QuotationView>;
  readonly updateQuotation: Call<UpdateQuotationInput, QuotationView>;
  readonly sendQuotation: Call<QuotationAction, QuotationView>;
  readonly acceptQuotation: Call<QuotationAction, QuotationView>;
  readonly rejectQuotation: Call<RejectQuotationInput, QuotationView>;
  readonly convertQuotationToOrder: Call<QuotationAction, SalesOrderView>;
  readonly listSalesOrders: Call<PageInput, PageView<SalesOrderView>>;
  readonly getSalesOrder: Call<DocumentRef, SalesOrderView>;
  readonly createSalesOrder: Call<DocumentContentInput, SalesOrderView>;
  readonly confirmSalesOrder: Call<SalesOrderAction, SalesOrderView>;
  readonly cancelSalesOrder: Call<CancelSalesOrderInput, SalesOrderView>;
  readonly listRecurringInvoices: Call<PageInput, PageView<RecurringInvoiceView>>;
  readonly createRecurringInvoice: Call<RecurringInvoiceInput, RecurringInvoiceView>;
  readonly setRecurringStatus: Call<SetRecurringStatusInput, RecurringInvoiceView>;
  readonly posCheckout: Call<PosCheckoutInput, PosReceiptView>;
  /** The open drawer session of a branch, or null when the drawer is closed. */
  readonly currentCashSession: Call<{ readonly branchId: string }, CashSessionView | null>;
  readonly openCashSession: Call<OpenCashSessionInput, CashSessionView>;
  readonly closeCashSession: Call<CloseCashSessionInput, CashSessionView>;
}

const pending = notConnected('sales');

/** The sales module is not wired yet: every call answers `MODULE_NOT_CONNECTED`. No data. */
export const notConnectedSales: SalesGateway = {
  module: 'sales',
  connected: false,
  listInvoices: pending,
  getInvoice: pending,
  listInvoicePayments: pending,
  listInvoiceCreditNotes: pending,
  createDraftInvoice: pending,
  updateDraftInvoice: pending,
  issueInvoice: pending,
  voidInvoice: pending,
  recordPayment: pending,
  issueCreditNote: pending,
  shareInvoice: pending,
  getQrPayload: pending,
  buildUpiIntent: pending,
  getPrintModel: pending,
  createProforma: pending,
  convertToInvoice: pending,
  createChallan: pending,
  listCreditNotes: pending,
  listQuotations: pending,
  getQuotation: pending,
  createQuotation: pending,
  updateQuotation: pending,
  sendQuotation: pending,
  acceptQuotation: pending,
  rejectQuotation: pending,
  convertQuotationToOrder: pending,
  listSalesOrders: pending,
  getSalesOrder: pending,
  createSalesOrder: pending,
  confirmSalesOrder: pending,
  cancelSalesOrder: pending,
  listRecurringInvoices: pending,
  createRecurringInvoice: pending,
  setRecurringStatus: pending,
  posCheckout: pending,
  currentCashSession: pending,
  openCashSession: pending,
  closeCashSession: pending,
};

/**
 * The sales gateway for this request. `@pravah/sales` exports no public API yet (README "Wiring
 * status": pending), so this is the not-connected adapter; when `container.sales` exists, return
 * an adapter over it here.
 */
export function getSalesGateway(): Promise<SalesGateway> {
  return Promise.resolve(notConnectedSales);
}
