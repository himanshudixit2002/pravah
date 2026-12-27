import { type EntitlementService, type IdGenerator, type Logger, type Clock } from '@pravah/kernel';
import {
  type CashCloseRepository,
  type ChallanRepository,
  type CreditNoteRepository,
  type CustomerDirectory,
  type DocumentShareSender,
  type InvoiceLookup,
  type InvoiceOutstandingLookup,
  type InvoiceOwnershipLookup,
  type InvoiceRepository,
  type PaymentRecordRepository,
  type PendingOrderRepository,
  type ProductCatalog,
  type QrSigner,
  type QuotationRepository,
  type RecurringInvoiceRepository,
  type RewardsRedemptionPort,
  type SalesOrderRepository,
  type SalesSettingsSource,
  type SellerProfileSource,
  type TaxEngine,
} from '../domain/ports';

/**
 * Everything the use cases of the sales context need. Composition roots build it once with the
 * in-memory or the Supabase adapters; each use case declares the subset it uses with `Pick`.
 * Repositories publish their own events (ADR-0051), so there is no publisher here.
 */
export interface SalesDeps {
  readonly invoices: InvoiceRepository;
  readonly payments: PaymentRecordRepository;
  readonly creditNotes: CreditNoteRepository;
  readonly quotations: QuotationRepository;
  readonly salesOrders: SalesOrderRepository;
  readonly challans: ChallanRepository;
  readonly recurring: RecurringInvoiceRepository;
  readonly cashSessions: CashCloseRepository;
  readonly pendingOrders: PendingOrderRepository;
  readonly invoiceLookup: InvoiceLookup;
  readonly outstandingLookup: InvoiceOutstandingLookup;
  readonly ownershipLookup: InvoiceOwnershipLookup;
  readonly tax: TaxEngine;
  readonly settings: SalesSettingsSource;
  readonly sellers: SellerProfileSource;
  readonly customers: CustomerDirectory;
  readonly catalog: ProductCatalog;
  readonly qrSigner: QrSigner;
  readonly rewards: RewardsRedemptionPort;
  readonly share: DocumentShareSender;
  readonly entitlements: EntitlementService;
  readonly ids: IdGenerator;
  /** Event handlers and jobs have no request context; they read time from here. */
  readonly clock: Clock;
  readonly logger: Logger;
  /** Where scanned QR codes and share links land (`SALES_PUBLIC_BASE_URL`). */
  readonly publicBaseUrl: string;
}
