/**
 * @pravah/sales public API. Other modules import only from this file (contract suites ship
 * separately through `@pravah/sales/testing`, for tests only).
 * Quotations, sales orders, GST invoices, proformas, payments and advances, credit notes, delivery
 * challans, recurring invoices, POS with cash close, gapless numbering, invoice QR, UPI intents.
 */
export const MODULE_NAME = 'sales' as const;

// Domain
export * from './domain/ids';
export { SalesErrors, type SalesErrorCode } from './domain/errors';
export { defineStateMachine, type StateMachine, type TransitionTable } from './domain/state-machine';
export { allocateByWeights } from './domain/allocation';
export {
  MAX_DISCOUNT_BASIS_POINTS,
  discountAmount,
  discountFromJson,
  discountToJson,
  flatDiscount,
  percentDiscount,
  validateDiscount,
  type Discount,
  type DiscountJson,
} from './domain/discount';
export {
  addDays,
  addDaysToInstant,
  daysBetween,
  daysInMonth,
  fiscalYearLabel,
  isIsoDate,
  localDate,
  type IsoDate,
} from './domain/dates';
export { sha256Bytes, sha256Hex, toHex, utf8Bytes } from './domain/sha256';
export {
  InvoiceFingerprint,
  fingerprintInput,
  normaliseInvoiceNumber,
  type FingerprintParts,
} from './domain/fingerprint';
export {
  QR_PAYLOAD_VERSION,
  canonicalQrMessage,
  decodeQrToken,
  encodeQrToken,
  qrLink,
  type QrClaims,
  type QrToken,
} from './domain/qr-payload';
export { buildUpiIntent, type UpiIntentInput } from './domain/upi';
export {
  LINE_LIMITS,
  SUPPLY_TYPES,
  TAX_HEADS,
  isStockLine,
  validateLine,
  type LineInput,
  type LineSnapshot,
  type LineTax,
  type PricedLine,
  type SupplyType,
  type TaxHead,
} from './domain/line';
export type * from './domain/tax-computation';
export {
  finishPricing,
  grossOf,
  payableOf,
  prepareLines,
  taxRequestLines,
  verifyTotals,
  type DocumentTotals,
  type PreparedLine,
  type PricedDocument,
  type PricingInput,
} from './domain/pricing';
export {
  WALK_IN_CUSTOMER,
  resolvePlaceOfSupply,
  type AddressSnapshot,
  type CustomerSnapshot,
} from './domain/customer-snapshot';
export {
  COLLECTIBLE_STATUSES,
  INVOICE_STATUSES,
  INVOICE_TRANSITIONS,
  OPEN_STATUSES,
  canMoveInvoice,
  moveInvoice,
  outstandingOf,
  settledStatus,
  type InvoiceStatus,
  type SettlementFacts,
} from './domain/invoice-status';
export {
  INVOICE_SOURCE_TYPES,
  Invoice,
  type DraftContent,
  type InvoiceProps,
  type InvoiceSource,
  type InvoiceSourceType,
  type IssueFacts,
  type NewDraft,
  type SettlementChange,
} from './domain/invoice';
export {
  REDEMPTION_KINDS,
  REDEMPTION_REJECTIONS,
  REDEMPTION_TREATMENTS,
  discountRewards,
  tenderRewards,
  type AppliedReward,
  type RedemptionKind,
  type RedemptionQuote,
  type RedemptionRejection,
  type RedemptionTreatment,
} from './domain/redemption';
export {
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PaymentRecord,
  type PaymentKind,
  type PaymentMethod,
  type PaymentRecordProps,
  type PaymentStatus,
  type RefundEntry,
} from './domain/payment-record';
export {
  CreditNote,
  breakupOf,
  planCreditNote,
  priorCredits,
  type AdjustmentRequest,
  type CreditNoteLine,
  type CreditNotePlanInput,
  type CreditNoteProps,
  type LineCredit,
  type ReturnRequest,
} from './domain/credit-note';
export { validateContent, type CommercialContent, type ConversionRef } from './domain/commercial';
export {
  QUOTATION_STATUSES,
  Quotation,
  quotationMachine,
  type NewQuotation,
  type QuotationEvent,
  type QuotationProps,
  type QuotationStatus,
} from './domain/quotation';
export {
  SALES_ORDER_STATUSES,
  SalesOrder,
  salesOrderMachine,
  type NewSalesOrder,
  type SalesOrderEvent,
  type SalesOrderProps,
  type SalesOrderStatus,
} from './domain/sales-order';
export {
  CHALLAN_PURPOSES,
  CHALLAN_STATUSES,
  DeliveryChallan,
  challanMachine,
  type ChallanEvent,
  type ChallanLine,
  type ChallanProps,
  type ChallanPurpose,
  type ChallanStatus,
  type NewChallan,
} from './domain/challan';
export {
  RECURRING_FREQUENCIES,
  RECURRING_STATUSES,
  RecurringInvoice,
  nextRun,
  occurrence,
  validateSchedule,
  type NewRecurringInvoice,
  type RecurringFrequency,
  type RecurringInvoiceProps,
  type RecurringSchedule,
  type RecurringStatus,
  type RecurringTemplate,
} from './domain/recurring';
export {
  CashSession,
  expectedTotals,
  varianceOf,
  type CashSessionProps,
  type MethodAmounts,
  type SessionTender,
} from './domain/cash-session';
export { MAX_TENDERS, planTenders, type TenderInput, type TenderPlan } from './domain/pos';
export {
  DEFAULT_REMINDER_CADENCE,
  REMINDER_KINDS,
  reminderFor,
  type ReminderCadence,
  type ReminderKind,
  type SentReminder,
} from './domain/reminders';
export { lateFeeFor, type LateFee, type LateFeeInput } from './domain/late-fee';
export {
  SALES_SERIES,
  defaultSalesSettings,
  defaultSeries,
  formatDocumentNumber,
  type SalesSeries,
  type SalesSettings,
  type SeriesFormat,
} from './domain/settings';
export type * from './domain/read-models';
export * from './domain/events';
export * from './domain/ports';
export * from './domain/testing/fixtures';

// Contracts
export * from './contracts';

// Application
export { type SalesDeps } from './application/deps';
export { createSalesModule, type SalesModule } from './application/module';
export {
  PERMISSIONS,
  isSystem,
  requireAnyMember,
  requireMember,
  requireSystem,
  systemContext,
} from './application/access';
export { buildContent, loadBuyer, priceDocument, resolveLines, snapshotName } from './application/document-builder';
export { buildQr, qrClaimsOf, verifyQr } from './application/invoice-support';
export * from './application/dto';
export { CreateDraftInvoiceUseCase } from './application/create-draft-invoice';
export { UpdateDraftInvoiceUseCase } from './application/update-draft-invoice';
export { IssueInvoiceUseCase } from './application/issue-invoice';
export { VoidInvoiceUseCase } from './application/void-invoice';
export { WriteOffInvoiceUseCase } from './application/write-off-invoice';
export { RecordPaymentUseCase } from './application/record-payment';
export { RecordAdvanceUseCase } from './application/record-advance';
export { AllocateAdvanceUseCase } from './application/allocate-advance';
export { IssueCreditNoteUseCase } from './application/issue-credit-note';
export { CreateProformaUseCase } from './application/create-proforma';
export { ConvertToInvoiceUseCase } from './application/convert-to-invoice';
export { CreateInvoiceFromOrderUseCase } from './application/create-invoice-from-order';
export { ShareInvoiceUseCase } from './application/share-invoice';
export { CreateQuotationUseCase } from './application/create-quotation';
export { UpdateQuotationUseCase } from './application/update-quotation';
export { SendQuotationUseCase } from './application/send-quotation';
export { AcceptQuotationUseCase } from './application/accept-quotation';
export { RejectQuotationUseCase } from './application/reject-quotation';
export { ConvertQuotationToOrderUseCase } from './application/convert-quotation-to-order';
export { CreateSalesOrderUseCase } from './application/create-sales-order';
export { ConfirmSalesOrderUseCase } from './application/confirm-sales-order';
export { FulfilSalesOrderUseCase } from './application/fulfil-sales-order';
export { CancelSalesOrderUseCase } from './application/cancel-sales-order';
export { CreateChallanUseCase } from './application/create-challan';
export { UpdateChallanStatusUseCase } from './application/update-challan-status';
export { CreateRecurringInvoiceUseCase } from './application/create-recurring-invoice';
export { SetRecurringStatusUseCase } from './application/set-recurring-status';
export { PosCheckoutUseCase } from './application/pos-checkout';
export { OpenCashSessionUseCase } from './application/open-cash-session';
export { CloseCashSessionUseCase } from './application/close-cash-session';
export { BuildUpiIntentQuery } from './application/queries/build-upi-intent';
export * from './application/queries/documents';
export * from './application/queries/invoices';
export * from './application/queries/lookups';
export * from './application/queries/pos';
export { GetInvoicePrintModelQuery } from './application/queries/print-model';
export * from './application/queries/qr';
export { RunRecurringInvoicesJob } from './application/jobs/run-recurring-invoices';
export { SendPaymentRemindersJob } from './application/jobs/send-payment-reminders';
export { MarkOverdueInvoicesJob } from './application/jobs/mark-overdue-invoices';
export { ApplyLateFeesJob } from './application/jobs/apply-late-fees';
export { ExpireQuotationsJob } from './application/jobs/expire-quotations';
export { customerMergedHandler } from './application/handlers/customer-merged';
export { orderDeliveredHandler, orderPlacedHandler } from './application/handlers/orders';
export { paymentCapturedHandler } from './application/handlers/payment-captured';
export { paymentRefundedHandler } from './application/handlers/payment-refunded';

// Infrastructure
export { InMemorySalesStore, type StoredReminder } from './infrastructure/in-memory/store';
export { InMemoryInvoiceRepository, pageInvoices, summaryOf } from './infrastructure/in-memory/invoice-repository';
export { InMemoryPaymentRecordRepository } from './infrastructure/in-memory/payment-repository';
export { InMemoryCreditNoteRepository } from './infrastructure/in-memory/credit-note-repository';
export {
  InMemoryChallanRepository,
  InMemoryQuotationRepository,
  InMemorySalesOrderRepository,
} from './infrastructure/in-memory/document-repositories';
export {
  InMemoryCashCloseRepository,
  InMemoryPendingOrderRepository,
  InMemoryRecurringInvoiceRepository,
} from './infrastructure/in-memory/other-repositories';
export { InMemoryInvoiceLookup } from './infrastructure/in-memory/lookups';
export {
  InMemoryCustomerDirectory,
  InMemoryProductCatalog,
  InMemorySalesSettings,
  InMemorySellerProfiles,
  InMemoryStockGateway,
  type StockCall,
} from './infrastructure/in-memory/services';
export {
  MockDocumentShareSender,
  MockEInvoicing,
  MockEWayBill,
  MockRewardsRedemption,
  type MockCode,
} from './infrastructure/mocks';
export { TaxCalculatorEngine } from './infrastructure/adapters/tax-engine';
export { WebCryptoQrSigner } from './infrastructure/adapters/qr-signer';
export {
  CatalogProductCatalog,
  CustomersModuleDirectory,
  InventoryStockGateway,
  toLineSnapshot,
} from './infrastructure/adapters/modules';
export {
  IN_MEMORY_QR_SECRET,
  createInMemorySales,
  type InMemorySales,
  type InMemorySalesOptions,
} from './infrastructure/factories';
export {
  FakeEntitlements,
  KIT,
  createSalesTestKit,
  type SalesTestKit,
} from './infrastructure/test-kit';
