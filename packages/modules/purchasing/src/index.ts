/**
 * @pravah/purchasing public API. Other modules import only from this file (contract suites ship
 * separately through `@pravah/purchasing/testing`, for tests only).
 * Vendors, purchase orders, goods receipts (stock in through inventory), vendor bills with GST input
 * and reverse charge, payments, debit notes and returns to vendor, expenses with categories,
 * recurring expenses and payables reminders.
 */
export const MODULE_NAME = 'purchasing' as const;

// Domain
export { documentNumber, lineValue, minQuantity, sumMoney, sumQuantities } from './domain/amounts';
export {
  buildBankDetails,
  maskAccountNumber,
  type VendorBankDetails,
  type VendorBankInput,
} from './domain/bank-details';
export {
  addDays,
  addMonths,
  compareIsoDates,
  fiscalYearOf,
  isIsoDate,
  isoDate,
  localDateOf,
  startOfLocalDay,
  type IsoDate,
} from './domain/dates';
export {
  buildDebitNote,
  planDebitNote,
  returnedLines,
  type DebitLinePlan,
  type DebitNoteLine,
  type DebitNoteProps,
  type DebitRequest,
} from './domain/debit-note';
export { PurchasingErrors, type PurchasingErrorCode } from './domain/errors';
export {
  debitNoteIssuedEvent,
  expenseRecordedEvent,
  goodsReceivedEvent,
  vendorBillDueEvent,
  vendorBillPaidEvent,
  vendorBillRecordedEvent,
  vendorBillVoidedEvent,
  type PendingEvent,
} from './domain/events';
export {
  amountPaidOut,
  buildExpense,
  type ExpenseDraft,
  type ExpenseProps,
} from './domain/expense';
export {
  categoryKeyFrom,
  createExpenseCategory,
  defaultExpenseCategories,
  isCategoryKey,
  type ExpenseCategoryProps,
} from './domain/expense-category';
export {
  buildGoodsReceipt,
  matchReceiptToOrder,
  unbilledQuantity,
  type GoodsReceiptLine,
  type GoodsReceiptProps,
  type ReceiptBatch,
  type ReceiptDraft,
  type ReceiptLineDraft,
} from './domain/goods-receipt';
export {
  GST_STATE_CODES,
  buildGstin,
  isGstStateCode,
  normalizeGstin,
  normalizePan,
} from './domain/gstin';
export {
  AGING_BUCKETS,
  agingBucketOf,
  summarizePayables,
  type AgingBucket,
  type PayablesSummary,
  type VendorPayables,
} from './domain/payables';
export {
  allocateOldestFirst,
  settleBills,
  type PaymentAllocation,
  type VendorPaymentProps,
} from './domain/payment';
export type * from './domain/ports';
export {
  cancelPurchaseOrder,
  closePurchaseOrder,
  draftPurchaseOrder,
  openQuantity,
  purchaseOrderMachine,
  receiveAgainstOrder,
  revisePurchaseOrder,
  sendPurchaseOrder,
  type PurchaseOrderContent,
  type PurchaseOrderEvent,
  type PurchaseOrderLine,
  type PurchaseOrderProps,
  type ReceivedAgainstLine,
} from './domain/purchase-order';
export {
  advanceSchedule,
  createRecurringExpense,
  dueOccurrences,
  occurrenceOn,
  setRecurringActive,
  type RecurringExpenseDraft,
  type RecurringExpenseProps,
} from './domain/recurring-expense';
export {
  defineStateMachine,
  type StateMachine,
  type TransitionTable,
} from './domain/state-machine';
export {
  TAX_TYPES,
  checkTaxConsistency,
  documentTotals,
  payableShare,
  taxApplies,
  zeroTotals,
  type DocumentTotals,
  type TaxBreakupEntry,
  type TaxContext,
  type TaxType,
  type TaxedAmounts,
} from './domain/taxes';
export * from './domain/types';
export {
  applyDebit,
  applyPayment,
  daysOverdue,
  draftVendorBill,
  dueReminderStage,
  isOpen,
  isOverdue,
  markReminded,
  outstandingOf,
  recordBill,
  reviseDraftBill,
  vendorBillMachine,
  voidBill,
  type DueReminderStage,
  type LineDebit,
  type VendorBillContent,
  type VendorBillEvent,
  type VendorBillLine,
  type VendorBillProps,
} from './domain/vendor-bill';
export {
  archiveVendor,
  chargesGst,
  createVendor,
  dueDateFor,
  requireActiveVendor,
  updateVendor,
  type NewVendor,
  type VendorAddress,
  type VendorAddressPatch,
  type VendorFields,
  type VendorProps,
} from './domain/vendor';
export {
  FIXTURE_ACTOR,
  FIXTURE_NOW,
  FIXTURE_ORG,
  aRecordedBill,
  aVendor,
  billContent,
  intraStateTax,
} from './domain/testing/fixtures';

// Contracts
export * from './contracts';

// Application
export { PERMISSIONS, VIEW_PERMISSIONS } from './application/access';
export { ArchiveVendorUseCase } from './application/archive-vendor';
export { CancelPurchaseOrderUseCase } from './application/cancel-purchase-order';
export { ClosePurchaseOrderUseCase } from './application/close-purchase-order';
export { CreateExpenseCategoryUseCase } from './application/create-expense-category';
export { CreatePurchaseOrderUseCase } from './application/create-purchase-order';
export { CreateRecurringExpenseUseCase } from './application/create-recurring-expense';
export { CreateVendorUseCase } from './application/create-vendor';
export { type PurchasingDeps } from './application/deps';
export * from './application/dto';
export { IssueDebitNoteUseCase } from './application/issue-debit-note';
export { createPurchasingModule, type PurchasingModule } from './application/module';
export {
  GetBillQuery,
  GetPayablesSummaryQuery,
  ListBillsQuery,
  ListDebitNotesQuery,
  ListVendorPaymentsQuery,
} from './application/queries/bills';
export {
  GetGoodsReceiptQuery,
  GetPurchaseOrderQuery,
  ListGoodsReceiptsQuery,
  ListPurchaseOrdersQuery,
} from './application/queries/documents';
export {
  GetExpenseSummaryQuery,
  ListExpenseCategoriesQuery,
  ListExpensesQuery,
  ListRecurringExpensesQuery,
} from './application/queries/expenses';
export { GetVendorQuery, ListVendorsQuery } from './application/queries/vendors';
export { ReceiveGoodsUseCase } from './application/receive-goods';
export { RecordExpenseUseCase } from './application/record-expense';
export { RecordVendorBillUseCase } from './application/record-vendor-bill';
export { RecordVendorPaymentUseCase } from './application/record-vendor-payment';
export { RemindPayablesDueUseCase } from './application/remind-payables-due';
export { ReturnToVendorUseCase } from './application/return-to-vendor';
export {
  RunRecurringExpensesUseCase,
  type RunRecurringExpensesOutput,
} from './application/run-recurring-expenses';
export { SendPurchaseOrderUseCase } from './application/send-purchase-order';
export { SetRecurringExpenseActiveUseCase } from './application/set-recurring-expense-active';
export {
  computeTaxes,
  resolveTaxContext,
  type TaxableLine,
  type TaxComputation,
} from './application/tax';
export { UpdatePurchaseOrderUseCase } from './application/update-purchase-order';
export { UpdateVendorUseCase } from './application/update-vendor';
export { VoidVendorBillUseCase } from './application/void-vendor-bill';

// Infrastructure. The Vitest contract suites in `infrastructure/__contracts__` are not exported here:
// importing this entry point must never load Vitest at runtime (ADR-0085).
export { CatalogProductCatalog } from './infrastructure/catalog-product-catalog';
export {
  createInMemoryPurchasing,
  createSupabasePurchasing,
  createSupabasePurchasingDeps,
  type InMemoryPurchasing,
  type InMemoryPurchasingFactoryOptions,
  type SupabasePurchasingOptions,
} from './infrastructure/factories';
export * from './infrastructure/in-memory';
export * from './infrastructure/supabase';
export {
  FakePurchasingEntitlements,
  MAIN_BRANCH_A,
  MAIN_BRANCH_B,
  PURCHASING_MEMBER_A,
  PURCHASING_ORG_A,
  PURCHASING_ORG_B,
  PURCHASING_OWNER_A,
  PURCHASING_OWNER_B,
  SECOND_BRANCH_A,
  createPurchasingTestKit,
  type ContextOptions,
  type PurchasingTestKit,
} from './infrastructure/test-kit';
