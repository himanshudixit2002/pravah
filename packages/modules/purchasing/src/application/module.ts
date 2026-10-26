import { type AnyEventHandler } from '@pravah/events';
import { ArchiveVendorUseCase } from './archive-vendor';
import { CancelPurchaseOrderUseCase } from './cancel-purchase-order';
import { ClosePurchaseOrderUseCase } from './close-purchase-order';
import { CreateExpenseCategoryUseCase } from './create-expense-category';
import { CreatePurchaseOrderUseCase } from './create-purchase-order';
import { CreateRecurringExpenseUseCase } from './create-recurring-expense';
import { CreateVendorUseCase } from './create-vendor';
import { type PurchasingDeps } from './deps';
import { IssueDebitNoteUseCase } from './issue-debit-note';
import {
  GetBillQuery,
  GetPayablesSummaryQuery,
  ListBillsQuery,
  ListDebitNotesQuery,
  ListVendorPaymentsQuery,
} from './queries/bills';
import {
  GetGoodsReceiptQuery,
  GetPurchaseOrderQuery,
  ListGoodsReceiptsQuery,
  ListPurchaseOrdersQuery,
} from './queries/documents';
import {
  GetExpenseSummaryQuery,
  ListExpenseCategoriesQuery,
  ListExpensesQuery,
  ListRecurringExpensesQuery,
} from './queries/expenses';
import { GetVendorQuery, ListVendorsQuery } from './queries/vendors';
import { ReceiveGoodsUseCase } from './receive-goods';
import { RecordExpenseUseCase } from './record-expense';
import { RecordVendorBillUseCase } from './record-vendor-bill';
import { RecordVendorPaymentUseCase } from './record-vendor-payment';
import { RemindPayablesDueUseCase } from './remind-payables-due';
import { ReturnToVendorUseCase } from './return-to-vendor';
import { RunRecurringExpensesUseCase } from './run-recurring-expenses';
import { SendPurchaseOrderUseCase } from './send-purchase-order';
import { SetRecurringExpenseActiveUseCase } from './set-recurring-expense-active';
import { UpdatePurchaseOrderUseCase } from './update-purchase-order';
import { UpdateVendorUseCase } from './update-vendor';
import { VoidVendorBillUseCase } from './void-vendor-bill';

/** Every use case, query and job of the context, wired to one set of dependencies. */
export interface PurchasingModule {
  readonly useCases: {
    readonly createVendor: CreateVendorUseCase;
    readonly updateVendor: UpdateVendorUseCase;
    readonly archiveVendor: ArchiveVendorUseCase;
    readonly createPurchaseOrder: CreatePurchaseOrderUseCase;
    readonly updatePurchaseOrder: UpdatePurchaseOrderUseCase;
    readonly sendPurchaseOrder: SendPurchaseOrderUseCase;
    readonly cancelPurchaseOrder: CancelPurchaseOrderUseCase;
    readonly closePurchaseOrder: ClosePurchaseOrderUseCase;
    readonly receiveGoods: ReceiveGoodsUseCase;
    readonly recordVendorBill: RecordVendorBillUseCase;
    readonly voidVendorBill: VoidVendorBillUseCase;
    readonly recordVendorPayment: RecordVendorPaymentUseCase;
    readonly issueDebitNote: IssueDebitNoteUseCase;
    readonly returnToVendor: ReturnToVendorUseCase;
    readonly recordExpense: RecordExpenseUseCase;
    readonly createExpenseCategory: CreateExpenseCategoryUseCase;
    readonly createRecurringExpense: CreateRecurringExpenseUseCase;
    readonly setRecurringExpenseActive: SetRecurringExpenseActiveUseCase;
  };
  readonly queries: {
    readonly listVendors: ListVendorsQuery;
    readonly getVendor: GetVendorQuery;
    readonly listPurchaseOrders: ListPurchaseOrdersQuery;
    readonly getPurchaseOrder: GetPurchaseOrderQuery;
    readonly listGoodsReceipts: ListGoodsReceiptsQuery;
    readonly getGoodsReceipt: GetGoodsReceiptQuery;
    readonly listBills: ListBillsQuery;
    readonly getBill: GetBillQuery;
    readonly listVendorPayments: ListVendorPaymentsQuery;
    readonly listDebitNotes: ListDebitNotesQuery;
    readonly getPayablesSummary: GetPayablesSummaryQuery;
    readonly listExpenses: ListExpensesQuery;
    readonly getExpenseSummary: GetExpenseSummaryQuery;
    readonly listExpenseCategories: ListExpenseCategoriesQuery;
    readonly listRecurringExpenses: ListRecurringExpensesQuery;
  };
  /** Scheduled jobs (service role, through pg_cron and the jobs Edge Function). */
  readonly jobs: {
    readonly runRecurringExpenses: RunRecurringExpensesUseCase;
    readonly remindPayablesDue: RemindPayablesDueUseCase;
  };
  /** Purchasing only publishes; it consumes no events. */
  readonly handlers: readonly AnyEventHandler[];
}

export function createPurchasingModule(deps: PurchasingDeps): PurchasingModule {
  return {
    useCases: {
      createVendor: new CreateVendorUseCase(deps),
      updateVendor: new UpdateVendorUseCase(deps),
      archiveVendor: new ArchiveVendorUseCase(deps),
      createPurchaseOrder: new CreatePurchaseOrderUseCase(deps),
      updatePurchaseOrder: new UpdatePurchaseOrderUseCase(deps),
      sendPurchaseOrder: new SendPurchaseOrderUseCase(deps),
      cancelPurchaseOrder: new CancelPurchaseOrderUseCase(deps),
      closePurchaseOrder: new ClosePurchaseOrderUseCase(deps),
      receiveGoods: new ReceiveGoodsUseCase(deps),
      recordVendorBill: new RecordVendorBillUseCase(deps),
      voidVendorBill: new VoidVendorBillUseCase(deps),
      recordVendorPayment: new RecordVendorPaymentUseCase(deps),
      issueDebitNote: new IssueDebitNoteUseCase(deps),
      returnToVendor: new ReturnToVendorUseCase(deps),
      recordExpense: new RecordExpenseUseCase(deps),
      createExpenseCategory: new CreateExpenseCategoryUseCase(deps),
      createRecurringExpense: new CreateRecurringExpenseUseCase(deps),
      setRecurringExpenseActive: new SetRecurringExpenseActiveUseCase(deps),
    },
    queries: {
      listVendors: new ListVendorsQuery(deps),
      getVendor: new GetVendorQuery(deps),
      listPurchaseOrders: new ListPurchaseOrdersQuery(deps),
      getPurchaseOrder: new GetPurchaseOrderQuery(deps),
      listGoodsReceipts: new ListGoodsReceiptsQuery(deps),
      getGoodsReceipt: new GetGoodsReceiptQuery(deps),
      listBills: new ListBillsQuery(deps),
      getBill: new GetBillQuery(deps),
      listVendorPayments: new ListVendorPaymentsQuery(deps),
      listDebitNotes: new ListDebitNotesQuery(deps),
      getPayablesSummary: new GetPayablesSummaryQuery(deps),
      listExpenses: new ListExpensesQuery(deps),
      getExpenseSummary: new GetExpenseSummaryQuery(deps),
      listExpenseCategories: new ListExpenseCategoriesQuery(deps),
      listRecurringExpenses: new ListRecurringExpensesQuery(deps),
    },
    jobs: {
      runRecurringExpenses: new RunRecurringExpensesUseCase(deps),
      remindPayablesDue: new RemindPayablesDueUseCase(deps),
    },
    handlers: [],
  };
}
