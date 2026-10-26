import { type EntitlementService, type IdGenerator } from '@pravah/kernel';
import { type TaxCalculator } from '@pravah/tax';
import {
  type BusinessProfileSource,
  type DebitNoteRepository,
  type ExpenseCategoryRepository,
  type ExpenseRepository,
  type GoodsReceiptRepository,
  type PayablesReminderRepository,
  type ProductCatalog,
  type PurchaseOrderRepository,
  type RecurringExpenseRepository,
  type VendorBillRepository,
  type VendorPaymentRepository,
  type VendorRepository,
} from '../domain/ports';

/**
 * Everything the use cases of this context need. Composition roots build it once with either the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 *
 * There is no publisher here: every event-producing write is a unit of work in its repository
 * (ADR-0051). The SQL functions append to the outbox in their transaction; the in-memory adapters
 * publish to the bus they were built with.
 */
export interface PurchasingDeps {
  readonly vendors: VendorRepository;
  readonly purchaseOrders: PurchaseOrderRepository;
  readonly receipts: GoodsReceiptRepository;
  readonly bills: VendorBillRepository;
  readonly payments: VendorPaymentRepository;
  readonly debitNotes: DebitNoteRepository;
  readonly expenses: ExpenseRepository;
  readonly expenseCategories: ExpenseCategoryRepository;
  readonly recurringExpenses: RecurringExpenseRepository;
  readonly reminders: PayablesReminderRepository;
  readonly catalog: ProductCatalog;
  readonly business: BusinessProfileSource;
  /** GST on purchase documents (`IndianGstCalculator` from `@pravah/tax`). */
  readonly taxCalculator: TaxCalculator;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
}
