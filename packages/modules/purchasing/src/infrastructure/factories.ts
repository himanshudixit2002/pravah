import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
} from '@pravah/kernel';
import { IndianGstCalculator, type TaxCalculator } from '@pravah/tax';
import { type PurchasingDeps } from '../application/deps';
import { createPurchasingModule, type PurchasingModule } from '../application/module';
import {
  type BusinessProfileSource,
  type InventoryGateway,
  type ProductCatalog,
} from '../domain/ports';
import {
  SupabaseBusinessProfiles,
  SupabaseDebitNoteRepository,
  SupabaseExpenseCategoryRepository,
  SupabaseExpenseRepository,
  SupabaseGoodsReceiptRepository,
  SupabasePayablesReminderRepository,
  SupabaseProductCatalog,
  SupabasePurchaseOrderRepository,
  SupabaseRecurringExpenseRepository,
  SupabaseVendorBillRepository,
  SupabaseVendorPaymentRepository,
  SupabaseVendorRepository,
  asPurchasingClientLike,
  type PurchasingClient,
} from './supabase';
import {
  InMemoryBusinessProfiles,
  InMemoryDebitNoteRepository,
  InMemoryExpenseCategoryRepository,
  InMemoryExpenseRepository,
  InMemoryGoodsReceiptRepository,
  InMemoryPayablesReminderRepository,
  InMemoryProductCatalog,
  InMemoryPurchaseOrderRepository,
  InMemoryPurchasingDatabase,
  InMemoryRecurringExpenseRepository,
  InMemoryVendorBillRepository,
  InMemoryVendorPaymentRepository,
  InMemoryVendorRepository,
  RecordingInventoryGateway,
} from './in-memory';

export interface InMemoryPurchasingFactoryOptions {
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly publisher?: EventPublisher;
  readonly entitlements?: EntitlementService;
  readonly taxCalculator?: TaxCalculator;
  /** Defaults to an empty `InMemoryProductCatalog`; pass `CatalogProductCatalog` to use a catalog module. */
  readonly catalog?: ProductCatalog;
  readonly business?: BusinessProfileSource;
  readonly inventory?: InventoryGateway;
  readonly timeZone?: string;
  readonly fiscalYearStartMonth?: number;
}

export interface InMemoryPurchasing {
  readonly db: InMemoryPurchasingDatabase;
  readonly deps: PurchasingDeps;
  readonly module: PurchasingModule;
}

/** Everything wired to in-memory adapters: tests, demos and other modules' test setups. */
export function createInMemoryPurchasing(
  options: InMemoryPurchasingFactoryOptions = {},
): InMemoryPurchasing {
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? new CryptoIdGenerator();
  const db = new InMemoryPurchasingDatabase(
    ids,
    clock,
    options.publisher ?? new InMemoryEventBus(),
    options.inventory ?? new RecordingInventoryGateway(),
    {
      ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
      ...(options.fiscalYearStartMonth === undefined
        ? {}
        : { fiscalYearStartMonth: options.fiscalYearStartMonth }),
    },
  );
  const deps: PurchasingDeps = {
    vendors: new InMemoryVendorRepository(db),
    purchaseOrders: new InMemoryPurchaseOrderRepository(db),
    receipts: new InMemoryGoodsReceiptRepository(db),
    bills: new InMemoryVendorBillRepository(db),
    payments: new InMemoryVendorPaymentRepository(db),
    debitNotes: new InMemoryDebitNoteRepository(db),
    expenses: new InMemoryExpenseRepository(db),
    expenseCategories: new InMemoryExpenseCategoryRepository(db),
    recurringExpenses: new InMemoryRecurringExpenseRepository(db),
    reminders: new InMemoryPayablesReminderRepository(db),
    catalog: options.catalog ?? new InMemoryProductCatalog(),
    business: options.business ?? new InMemoryBusinessProfiles(),
    taxCalculator: options.taxCalculator ?? new IndianGstCalculator(),
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
  };
  return { db, deps, module: createPurchasingModule(deps) };
}

export interface SupabasePurchasingOptions {
  /** A supabase-js client (the member's RLS client, or the service role for the jobs). */
  readonly client: PurchasingClient;
  readonly entitlements: EntitlementService;
  readonly ids?: IdGenerator;
  readonly taxCalculator?: TaxCalculator;
}

/**
 * Dependencies backed by Supabase. Every event-producing write is a SQL function that appends to
 * the outbox and moves stock in its own transaction, so there is no publisher and no inventory
 * gateway here (ADR-0051, ADR-0064).
 */
export function createSupabasePurchasingDeps(options: SupabasePurchasingOptions): PurchasingDeps {
  const client = asPurchasingClientLike(options.client);
  return {
    vendors: new SupabaseVendorRepository(client),
    purchaseOrders: new SupabasePurchaseOrderRepository(client),
    receipts: new SupabaseGoodsReceiptRepository(client),
    bills: new SupabaseVendorBillRepository(client),
    payments: new SupabaseVendorPaymentRepository(client),
    debitNotes: new SupabaseDebitNoteRepository(client),
    expenses: new SupabaseExpenseRepository(client),
    expenseCategories: new SupabaseExpenseCategoryRepository(client),
    recurringExpenses: new SupabaseRecurringExpenseRepository(client),
    reminders: new SupabasePayablesReminderRepository(client),
    catalog: new SupabaseProductCatalog(client),
    business: new SupabaseBusinessProfiles(client),
    taxCalculator: options.taxCalculator ?? new IndianGstCalculator(),
    entitlements: options.entitlements,
    ids: options.ids ?? new CryptoIdGenerator(),
  };
}

/** Supabase adapters plus the module in one call, for app composition roots. */
export function createSupabasePurchasing(options: SupabasePurchasingOptions): {
  readonly deps: PurchasingDeps;
  readonly module: PurchasingModule;
} {
  const deps = createSupabasePurchasingDeps(options);
  return { deps, module: createPurchasingModule(deps) };
}
