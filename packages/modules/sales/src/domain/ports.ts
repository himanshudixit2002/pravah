import {
  type AsyncResult,
  type BranchId,
  type CustomerId,
  type DomainError,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type Quantity,
  type Result,
  type UserId,
} from '@pravah/kernel';
import { type CashSession, type MethodAmounts } from './cash-session';
import { type DeliveryChallan } from './challan';
import { type CreditNote } from './credit-note';
import { type CustomerSnapshot } from './customer-snapshot';
import { type IsoDate } from './dates';
import {
  type CashSessionId,
  type ChallanId,
  type CreditNoteId,
  type InvoiceId,
  type PaymentRecordId,
  type QuotationId,
  type RecurringInvoiceId,
  type SalesOrderId,
} from './ids';
import { type Invoice, type InvoiceSourceType } from './invoice';
import { type LineSnapshot } from './line';
import { type PaymentMethod, type PaymentRecord } from './payment-record';
import { type TenderInput } from './pos';
import { type Quotation } from './quotation';
import {
  type InvoiceFacts,
  type InvoiceListQuery,
  type InvoiceOutstanding,
  type InvoiceSummary,
  type MyInvoiceQuery,
  type PurchaseOwnership,
  type ReminderCandidate,
} from './read-models';
import { type RecurringInvoice } from './recurring';
import {
  type AppliedReward,
  type RedemptionQuote,
  type RedemptionRejection,
} from './redemption';
import { type ReminderKind } from './reminders';
import { type SalesOrder } from './sales-order';
import { type SalesSettings } from './settings';
import { type TaxComputation, type TaxRequest } from './tax-computation';

/** Who and when, for writes started by a member or by the event worker (actor null). */
export interface WriteMeta {
  readonly actorId: UserId | null;
  readonly correlationId: string;
  readonly now: Date;
}

// ---------------------------------------------------------------------------------------------
// Repositories. Every write that spans tables or publishes an event is one unit of work: the
// Supabase adapter calls the SQL function named in the TSDoc (ADR-0005), which appends the events
// in the same transaction; the in-memory adapter applies the same rules and publishes the same
// events to the injected EventPublisher (ADR-0051). Use cases never publish these events.
// ---------------------------------------------------------------------------------------------

export interface IssueOutcome {
  readonly invoice: Invoice;
  /** True when the idempotency key was seen before: nothing changed, no event. */
  readonly replayed: boolean;
}

export interface PosCheckoutCommand {
  readonly invoice: Invoice;
  readonly cashSessionId: CashSessionId;
  readonly tenders: readonly TenderInput[];
  readonly idempotencyKey: string;
}

export interface CheckoutOutcome {
  readonly invoice: Invoice;
  readonly payments: readonly PaymentRecord[];
  readonly replayed: boolean;
}

export interface InvoiceRepository {
  findById(organizationId: OrganizationId, id: InvoiceId): AsyncResult<Invoice | null>;
  findBySource(
    organizationId: OrganizationId,
    type: InvoiceSourceType,
    sourceId: string,
    period: string | null,
  ): AsyncResult<Invoice | null>;
  list(query: InvoiceListQuery): AsyncResult<Page<InvoiceSummary>>;
  /** Customer side: invoices of every customer row linked to the user (never drafts). */
  listForUser(userId: UserId, query: MyInvoiceQuery): AsyncResult<Page<InvoiceSummary>>;
  /**
   * `sales_save_invoice_draft`: inserts a new draft (`expectedVersion` null) or replaces a draft's
   * content (optimistic concurrency). A proforma is numbered (series `proforma`) on first save.
   */
  saveDraft(invoice: Invoice, expectedVersion: number | null, meta: WriteMeta): AsyncResult<Invoice>;
  /**
   * `sales_issue_invoice`: plan limit, gapless number, fingerprint, `inventory_issue` for stock
   * lines, status → issued, `InvoiceIssued`. Idempotent by key; a key reused for another invoice
   * is `SALES_IDEMPOTENCY_KEY_REUSED`.
   */
  issue(
    command: {
      organizationId: OrganizationId;
      invoiceId: InvoiceId;
      idempotencyKey: string;
      /**
       * ADR-0076: the order's delivery already issued the stock. In-memory adapters honour the flag;
       * `sales_issue_invoice` reads `orders.stock_issued_by` itself, the authoritative fact.
       */
      stockAlreadyIssued?: boolean | undefined;
    },
    meta: WriteMeta,
  ): AsyncResult<IssueOutcome>;
  /** `sales_void_invoice`: issued invoices also return their stock and publish `InvoiceVoided`. */
  void(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; reason: string; expectedVersion: number },
    meta: WriteMeta,
  ): AsyncResult<Invoice>;
  /** `sales_write_off`: `InvoiceWrittenOff` then `InvoicePaid`. */
  writeOff(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; reason: string; expectedVersion: number },
    meta: WriteMeta,
  ): AsyncResult<Invoice>;
  /** `sales_attach_qr_signature`: caches the QR signature of an issued invoice (set once). */
  attachQrSignature(organizationId: OrganizationId, invoiceId: InvoiceId, signature: string): AsyncResult<void>;
  /**
   * `sales_pos_checkout`: draft + issue + payments + applied rewards in one transaction; publishes
   * `InvoiceIssued`, one `InvoicePaymentRecorded` per non-voucher tender and `InvoicePaid` when
   * settled. Idempotent by key.
   */
  checkout(command: PosCheckoutCommand, meta: WriteMeta): AsyncResult<CheckoutOutcome>;
  /** `sales_mark_overdue` (worker): flips collectible invoices past due to overdue; returns how many. */
  markOverdue(asOf: Date, meta: WriteMeta): AsyncResult<number>;
  /** `sales_reminder_candidates` (worker): unpaid invoices due within `dueSoonDays` or overdue. */
  reminderCandidates(asOf: Date, dueSoonDays: number, limit: number): AsyncResult<ReminderCandidate[]>;
  /**
   * `sales_record_reminder` (worker): once per (invoice, kind, day); overdue and final reminders
   * publish `InvoiceOverdue`. False when that reminder was already recorded.
   */
  recordReminder(
    command: { organizationId: OrganizationId; invoiceId: InvoiceId; kind: ReminderKind; sentOn: IsoDate; channel: string | null },
    meta: WriteMeta,
  ): AsyncResult<boolean>;
  /** `sales_reassign_customer` (worker, ADR-0075): folds merged customers into the survivor. */
  reassignCustomer(
    organizationId: OrganizationId,
    survivor: CustomerId,
    losers: readonly CustomerId[],
    meta: WriteMeta,
  ): AsyncResult<number>;
}

export interface RecordPaymentCommand {
  readonly id: PaymentRecordId;
  readonly organizationId: OrganizationId;
  readonly invoiceId: InvoiceId;
  readonly method: PaymentMethod;
  readonly amount: Money;
  readonly reference: string | null;
  readonly bankAccountId: string | null;
  readonly receivedAt: Date;
  readonly gatewayPaymentId: string | null;
  readonly idempotencyKey: string | null;
  readonly notes: string | null;
}

export interface PaymentOutcome {
  readonly payment: PaymentRecord;
  readonly invoice: Invoice;
  readonly replayed: boolean;
}

export interface RecordAdvanceCommand {
  readonly id: PaymentRecordId;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly branchId: BranchId | null;
  readonly method: PaymentMethod;
  readonly amount: Money;
  readonly reference: string | null;
  readonly bankAccountId: string | null;
  readonly receivedAt: Date;
  readonly idempotencyKey: string | null;
  readonly notes: string | null;
}

export interface RefundOutcome {
  readonly payment: PaymentRecord;
  readonly invoice: Invoice;
  readonly applied: boolean;
}

export interface PaymentRecordRepository {
  /**
   * `sales_record_payment`: partial or full; overpaying is `SALES_PAYMENT_EXCEEDS_OUTSTANDING`.
   * Publishes `InvoicePaymentRecorded` and, when settled, `InvoicePaid`. Idempotent by key and by
   * gateway payment id.
   */
  record(command: RecordPaymentCommand, meta: WriteMeta): AsyncResult<PaymentOutcome>;
  /** `sales_record_advance`: money received before any invoice (no event until allocated). */
  recordAdvance(command: RecordAdvanceCommand, meta: WriteMeta): AsyncResult<{ payment: PaymentRecord; replayed: boolean }>;
  /** `sales_allocate_advance`: moves part of an advance onto an invoice of the same customer. */
  allocateAdvance(
    command: {
      id: PaymentRecordId;
      organizationId: OrganizationId;
      advanceId: PaymentRecordId;
      invoiceId: InvoiceId;
      amount: Money;
      idempotencyKey: string | null;
    },
    meta: WriteMeta,
  ): AsyncResult<PaymentOutcome>;
  /**
   * `sales_record_refund` (worker): a gateway refund lowers the matching payment and the invoice's
   * paid amount, once per refund id. Null when no payment matches the gateway payment id.
   */
  recordRefund(
    command: {
      organizationId: OrganizationId;
      gatewayPaymentId: string;
      refundId: string;
      amount: Money;
      reason: string;
      at: Date;
    },
    meta: WriteMeta,
  ): AsyncResult<RefundOutcome | null>;
  findById(organizationId: OrganizationId, id: PaymentRecordId): AsyncResult<PaymentRecord | null>;
  listForInvoice(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<PaymentRecord[]>;
  listAdvances(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<PaymentRecord[]>;
}

export interface CreditNoteRepository {
  /**
   * `sales_issue_credit_note`: re-checks the caps, numbers it (series `credit_note`), lowers the
   * invoice, calls `inventory_return` for restocked lines and publishes `CreditNoteIssued` (and
   * `InvoicePaid` when the credit settles the invoice). Idempotent by key.
   */
  issue(
    command: { creditNote: CreditNote; idempotencyKey: string },
    meta: WriteMeta,
  ): AsyncResult<{ creditNote: CreditNote; invoice: Invoice; replayed: boolean }>;
  findById(organizationId: OrganizationId, id: CreditNoteId): AsyncResult<CreditNote | null>;
  listForInvoice(organizationId: OrganizationId, invoiceId: InvoiceId): AsyncResult<CreditNote[]>;
}

export type QuotationTransition =
  | { readonly event: 'send' }
  | { readonly event: 'accept' }
  | { readonly event: 'reject'; readonly reason: string | null }
  | { readonly event: 'expire' }
  | { readonly event: 'convert'; readonly convertedType: 'sales_order' | 'invoice'; readonly convertedId: string };

export interface QuotationRepository {
  findById(organizationId: OrganizationId, id: QuotationId): AsyncResult<Quotation | null>;
  list(organizationId: OrganizationId, branchScope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<Quotation>>;
  /** `sales_save_quotation`: insert or replace a draft (optimistic concurrency). */
  saveDraft(quotation: Quotation, expectedVersion: number | null, meta: WriteMeta): AsyncResult<Quotation>;
  /** `sales_quotation_transition`: `send` assigns the number (series `quotation`). */
  transition(
    organizationId: OrganizationId,
    id: QuotationId,
    transition: QuotationTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<Quotation>;
  /** Sent quotations past `validUntil` on `today` (the expiry job). */
  listExpired(today: IsoDate, limit: number): AsyncResult<Quotation[]>;
}

export type SalesOrderTransition =
  | { readonly event: 'confirm' }
  | { readonly event: 'fulfil'; readonly invoiceId: string | null }
  | { readonly event: 'cancel'; readonly reason: string };

export interface SalesOrderRepository {
  findById(organizationId: OrganizationId, id: SalesOrderId): AsyncResult<SalesOrder | null>;
  list(organizationId: OrganizationId, branchScope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<SalesOrder>>;
  /** `sales_save_sales_order`. */
  saveDraft(order: SalesOrder, expectedVersion: number | null, meta: WriteMeta): AsyncResult<SalesOrder>;
  /** `sales_sales_order_transition`: `confirm` assigns the number (series `sales_order`). */
  transition(
    organizationId: OrganizationId,
    id: SalesOrderId,
    transition: SalesOrderTransition,
    expectedVersion: number,
    meta: WriteMeta,
  ): AsyncResult<SalesOrder>;
}

export interface ChallanRepository {
  /** `sales_create_challan`: numbered (series `challan`) on creation. */
  create(challan: DeliveryChallan, meta: WriteMeta): AsyncResult<DeliveryChallan>;
  findById(organizationId: OrganizationId, id: ChallanId): AsyncResult<DeliveryChallan | null>;
  list(organizationId: OrganizationId, branchScope: readonly BranchId[] | null, page: PageRequest): AsyncResult<Page<DeliveryChallan>>;
  /** `sales_challan_transition`. */
  transition(
    organizationId: OrganizationId,
    id: ChallanId,
    transition: { event: 'deliver' } | { event: 'cancel'; reason: string },
    meta: WriteMeta,
  ): AsyncResult<DeliveryChallan>;
}

export interface RecurringInvoiceRepository {
  findById(organizationId: OrganizationId, id: RecurringInvoiceId): AsyncResult<RecurringInvoice | null>;
  list(organizationId: OrganizationId, page: PageRequest): AsyncResult<Page<RecurringInvoice>>;
  /** `sales_save_recurring_invoice`: insert or update (optimistic concurrency). */
  save(recurring: RecurringInvoice, expectedVersion: number | null, meta: WriteMeta): AsyncResult<RecurringInvoice>;
  /** Active schedules due on or before `today` (worker). */
  listDue(today: IsoDate, limit: number): AsyncResult<RecurringInvoice[]>;
  /** `sales_record_recurring_run` (worker): advances only if `runOn` is still the next run. */
  recordRun(
    organizationId: OrganizationId,
    id: RecurringInvoiceId,
    runOn: IsoDate,
    invoiceId: InvoiceId,
    meta: WriteMeta,
  ): AsyncResult<RecurringInvoice>;
}

export interface CashCloseRepository {
  /** `sales_open_cash_session`: one open session per branch. */
  open(session: CashSession, meta: WriteMeta): AsyncResult<CashSession>;
  findById(organizationId: OrganizationId, id: CashSessionId): AsyncResult<CashSession | null>;
  findOpen(organizationId: OrganizationId, branchId: BranchId): AsyncResult<CashSession | null>;
  list(organizationId: OrganizationId, branchId: BranchId | null, page: PageRequest): AsyncResult<Page<CashSession>>;
  /**
   * `sales_close_cash_session`: expected totals come from the session's recorded tenders inside the
   * transaction; publishes `CashSessionClosed`.
   */
  close(
    command: {
      organizationId: OrganizationId;
      sessionId: CashSessionId;
      counted: MethodAmounts;
      notes: string | null;
      expectedVersion: number;
    },
    meta: WriteMeta,
  ): AsyncResult<CashSession>;
}

/** Storefront order lines from `OrderPlaced`, kept until the order is delivered and invoiced. */
export interface PendingOrderLine {
  readonly productId: string;
  readonly variantId: string | null;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
}

export interface PendingOrder {
  readonly organizationId: OrganizationId;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerId: CustomerId;
  readonly branchId: BranchId | null;
  readonly lines: readonly PendingOrderLine[];
  readonly total: Money;
  readonly placedAt: Date;
  readonly invoiceId: InvoiceId | null;
  /** Gateway payments captured for the order before its invoice existed. */
  readonly payments: readonly { paymentId: string; amount: Money; method: PaymentMethod; capturedAt: Date }[];
}

export interface PendingOrderRepository {
  /** `sales_store_pending_order` (worker): idempotent by order id. */
  store(order: PendingOrder): AsyncResult<void>;
  find(organizationId: OrganizationId, orderId: string): AsyncResult<PendingOrder | null>;
  /** Remembers a captured payment of the order (idempotent by payment id). */
  addPayment(
    organizationId: OrganizationId,
    orderId: string,
    payment: PendingOrder['payments'][number],
  ): AsyncResult<PendingOrder | null>;
  markInvoiced(organizationId: OrganizationId, orderId: string, invoiceId: InvoiceId): AsyncResult<void>;
}

// ---------------------------------------------------------------------------------------------
// Query ports other modules use (payments, rewards, reviews, orders).
// ---------------------------------------------------------------------------------------------

/** Rewards (claims by QR, by number, fingerprint duplicates) and orders (linking). */
export interface InvoiceLookup {
  findById(organizationId: OrganizationId, invoiceId: string): AsyncResult<InvoiceFacts | null>;
  findByNumber(organizationId: OrganizationId, number: string): AsyncResult<InvoiceFacts | null>;
  findByFingerprint(organizationId: OrganizationId, fingerprint: string): AsyncResult<InvoiceFacts | null>;
}

/** Payments: what is still due on an invoice, for payment links. */
export interface InvoiceOutstandingLookup {
  outstanding(organizationId: OrganizationId, invoiceId: string): AsyncResult<InvoiceOutstanding | null>;
}

/** Reviews: the invoice if it belongs to a customer row linked to the user, else null. */
export interface InvoiceOwnershipLookup {
  purchaseOf(userId: UserId, organizationId: OrganizationId, invoiceId: string): AsyncResult<PurchaseOwnership | null>;
}

// ---------------------------------------------------------------------------------------------
// Gateways to other modules and services.
// ---------------------------------------------------------------------------------------------

/** The tax module's calculator seen from sales (adapter over `TaxCalculator`). */
export interface TaxEngine {
  compute(request: TaxRequest): Result<TaxComputation, DomainError>;
}

export interface SalesSettingsSource {
  get(organizationId: OrganizationId): AsyncResult<SalesSettings>;
}

/** The business as printed on a document. */
export interface SellerProfile {
  readonly organizationId: OrganizationId;
  readonly legalName: string;
  readonly displayName: string;
  readonly gstin: string | null;
  readonly pan: string | null;
  readonly stateCode: string | null;
  readonly address: Readonly<Record<string, unknown>>;
  readonly phone: string | null;
  readonly email: string | null;
  readonly logoFileId: string | null;
  readonly brandColor: string | null;
  readonly branchName: string | null;
  readonly footerNote: string | null;
  readonly termsAndConditions: string | null;
  readonly signatureFileId: string | null;
}

export interface SellerProfileSource {
  get(organizationId: OrganizationId, branchId: BranchId | null): AsyncResult<SellerProfile>;
}

export interface CustomerRecord {
  readonly id: CustomerId;
  readonly snapshot: CustomerSnapshot;
  readonly isActive: boolean;
}

/** Customers seen from sales (adapter over the customers module's repositories). */
export interface CustomerDirectory {
  find(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerRecord | null>;
}

export interface ProductHit {
  readonly productId: string;
  readonly variantId: string;
  readonly name: string;
  readonly variantName: string | null;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly unit: string;
  readonly sellingPrice: Money;
  readonly score: number;
}

/** The catalog seen from sales (adapter over the catalog module's repositories). */
export interface ProductCatalog {
  /** Active variants only; unknown or retired ones are absent. */
  snapshots(organizationId: OrganizationId, variantIds: readonly string[]): AsyncResult<LineSnapshot[]>;
  /** Snapshots of the products' default active variants (lines that name only a product). */
  productSnapshots(organizationId: OrganizationId, productIds: readonly string[]): AsyncResult<LineSnapshot[]>;
  search(organizationId: OrganizationId, query: string, limit: number): AsyncResult<ProductHit[]>;
  /** Exact barcode or SKU match (the POS scanner). */
  lookupCode(organizationId: OrganizationId, code: string): AsyncResult<LineSnapshot | null>;
}

export interface StockLine {
  readonly variantId: string | null;
  readonly productId: string | null;
  readonly quantity: Quantity;
}

/**
 * Stock movements of the in-memory units of work. In production the sales SQL functions call
 * `inventory_issue` / `inventory_return` inside their own transaction instead (ADR-0064).
 */
export interface StockGateway {
  issue(
    command: { organizationId: OrganizationId; branchId: BranchId | null; invoiceId: string; lines: readonly StockLine[] },
    meta: WriteMeta,
  ): AsyncResult<void>;
  returnStock(
    command: {
      organizationId: OrganizationId;
      referenceType: 'credit_note' | 'invoice_void';
      referenceId: string;
      invoiceId: string;
      lines: readonly StockLine[] | null;
    },
    meta: WriteMeta,
  ): AsyncResult<void>;
}

/** HMAC-SHA256 with a server-held secret (`SALES_QR_SECRET`). Signatures are lowercase hex. */
export interface QrSigner {
  sign(message: string): Promise<string>;
  verify(message: string, signature: string): Promise<boolean>;
}

export interface CartFacts {
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId | null;
  /** Bill amount before coupons and vouchers (after line and bill discounts). */
  readonly cartTotal: Money;
  readonly lines: readonly { productId: string | null; variantId: string | null; categoryId: string | null; quantity: Quantity; net: Money }[];
}

export type ValidateCodeResult =
  | { readonly valid: true; readonly quote: RedemptionQuote }
  | { readonly valid: false; readonly reason: RedemptionRejection };

/**
 * The coupon and voucher hook of the POS and checkout. Rewards implements it (wave 3,
 * `SalesRedemptionAdapter`); `MockRewardsRedemption` serves until then. `applyRedemption` reserves
 * the code for the invoice; rewards finalises it when it sees `InvoiceIssued`, and `release` frees
 * it when the checkout fails.
 */
export interface RewardsRedemptionPort {
  validateCode(code: string, cart: CartFacts): AsyncResult<ValidateCodeResult>;
  applyRedemption(
    quote: RedemptionQuote,
    context: { organizationId: OrganizationId; invoiceId: string; customerId: CustomerId | null; idempotencyKey: string },
  ): AsyncResult<AppliedReward>;
  release(
    reward: AppliedReward,
    context: { organizationId: OrganizationId; invoiceId: string; reason: string },
  ): AsyncResult<void>;
}

export const SHARE_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

export interface ShareMessage {
  readonly organizationId: OrganizationId;
  readonly channel: ShareChannel;
  /** Email address or E.164 phone number. */
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly link: string;
  readonly documentType: 'invoice' | 'quotation' | 'credit_note' | 'reminder';
  readonly documentId: string;
}

/** Sends a document link by email, SMS or WhatsApp through the messaging adapters. */
export interface DocumentShareSender {
  send(message: ShareMessage): AsyncResult<{ messageId: string }>;
}

/** GST e-invoicing (IRN) for an issued invoice. Designed now, built later. */
export interface EInvoicingPort {
  register(invoice: InvoiceFacts): AsyncResult<{ irn: string; acknowledgementNumber: string; signedQr: string }>;
}

/** E-way bills for goods in transit above the threshold. Designed now, built later. */
export interface EWayBillPort {
  generate(input: { invoice: InvoiceFacts; vehicleNumber: string | null; distanceKm: number }): AsyncResult<{ ewayBillNumber: string; validUntil: Date }>;
}
