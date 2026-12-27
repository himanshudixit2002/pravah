import { InMemoryEventBus, type EventPublisher } from '@pravah/events';
import {
  CryptoIdGenerator,
  noopLogger,
  systemClock,
  unlimitedEntitlements,
  type Clock,
  type EntitlementService,
  type IdGenerator,
  type Logger,
} from '@pravah/kernel';
import { type SalesDeps } from '../application/deps';
import { createSalesModule, type SalesModule } from '../application/module';
import {
  type DocumentShareSender,
  type QrSigner,
  type RewardsRedemptionPort,
  type StockGateway,
  type TaxEngine,
} from '../domain/ports';
import { defaultSalesSettings, type SalesSettings } from '../domain/settings';
import { WebCryptoQrSigner } from './adapters/qr-signer';
import { TaxCalculatorEngine } from './adapters/tax-engine';
import { InMemoryCreditNoteRepository } from './in-memory/credit-note-repository';
import {
  InMemoryChallanRepository,
  InMemoryQuotationRepository,
  InMemorySalesOrderRepository,
} from './in-memory/document-repositories';
import { InMemoryInvoiceRepository } from './in-memory/invoice-repository';
import { InMemoryInvoiceLookup } from './in-memory/lookups';
import {
  InMemoryCashCloseRepository,
  InMemoryPendingOrderRepository,
  InMemoryRecurringInvoiceRepository,
} from './in-memory/other-repositories';
import { InMemoryPaymentRecordRepository } from './in-memory/payment-repository';
import {
  InMemoryCustomerDirectory,
  InMemoryProductCatalog,
  InMemorySalesSettings,
  InMemorySellerProfiles,
  InMemoryStockGateway,
} from './in-memory/services';
import { InMemorySalesStore } from './in-memory/store';
import { MockDocumentShareSender, MockRewardsRedemption } from './mocks';

/** Demo/test secret for in-memory runs only; production reads `SALES_QR_SECRET`. */
export const IN_MEMORY_QR_SECRET = 'pravah-in-memory-qr-secret-for-tests-and-demos';

export interface InMemorySalesOptions {
  readonly publisher?: EventPublisher;
  readonly ids?: IdGenerator;
  readonly clock?: Clock;
  readonly logger?: Logger;
  readonly entitlements?: EntitlementService;
  /** Defaults to the real tax module calculator (`IndianGstCalculator`). */
  readonly tax?: TaxEngine;
  readonly settings?: SalesSettings;
  readonly stock?: StockGateway;
  readonly rewards?: RewardsRedemptionPort;
  readonly share?: DocumentShareSender;
  readonly qrSigner?: QrSigner;
  readonly publicBaseUrl?: string;
}

export interface InMemorySales {
  readonly module: SalesModule;
  readonly deps: SalesDeps;
  readonly store: InMemorySalesStore;
  readonly bus: EventPublisher;
  readonly catalog: InMemoryProductCatalog;
  readonly customers: InMemoryCustomerDirectory;
  readonly settings: InMemorySalesSettings;
  readonly sellers: InMemorySellerProfiles;
  readonly stock: StockGateway;
  readonly rewards: RewardsRedemptionPort;
  readonly share: DocumentShareSender;
}

/**
 * The whole sales module over in-memory adapters (tests, demos, other modules' tests). Events go to
 * the given publisher (an `InMemoryEventBus` by default); stock goes to an `InMemoryStockGateway`
 * unless a gateway over the real inventory module is passed.
 */
export function createInMemorySales(options: InMemorySalesOptions = {}): InMemorySales {
  const bus = options.publisher ?? new InMemoryEventBus();
  const ids = options.ids ?? new CryptoIdGenerator();
  const stock = options.stock ?? new InMemoryStockGateway();
  const store = new InMemorySalesStore(bus, ids, stock, options.settings ?? defaultSalesSettings({ supplierStateCode: '27' }));
  const lookup = new InMemoryInvoiceLookup(store);
  const catalog = new InMemoryProductCatalog();
  const customers = new InMemoryCustomerDirectory(store);
  const settings = new InMemorySalesSettings(store);
  const sellers = new InMemorySellerProfiles();
  const rewards = options.rewards ?? new MockRewardsRedemption();
  const share = options.share ?? new MockDocumentShareSender();
  const deps: SalesDeps = {
    invoices: new InMemoryInvoiceRepository(store),
    payments: new InMemoryPaymentRecordRepository(store),
    creditNotes: new InMemoryCreditNoteRepository(store),
    quotations: new InMemoryQuotationRepository(store),
    salesOrders: new InMemorySalesOrderRepository(store),
    challans: new InMemoryChallanRepository(store),
    recurring: new InMemoryRecurringInvoiceRepository(store),
    cashSessions: new InMemoryCashCloseRepository(store),
    pendingOrders: new InMemoryPendingOrderRepository(store),
    invoiceLookup: lookup,
    outstandingLookup: lookup,
    ownershipLookup: lookup,
    tax: options.tax ?? new TaxCalculatorEngine(),
    settings,
    sellers,
    customers,
    catalog,
    qrSigner: options.qrSigner ?? new WebCryptoQrSigner(IN_MEMORY_QR_SECRET),
    rewards,
    share,
    entitlements: options.entitlements ?? unlimitedEntitlements,
    ids,
    clock: options.clock ?? systemClock,
    logger: options.logger ?? noopLogger,
    publicBaseUrl: options.publicBaseUrl ?? 'http://localhost:3000',
  };
  return { module: createSalesModule(deps), deps, store, bus, catalog, customers, settings, sellers, stock, rewards, share };
}
