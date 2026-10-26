import {
  type AsyncResult,
  type CustomerId,
  type Money,
  type OrganizationId,
  type Page,
  type PageRequest,
  type UserId,
} from '@pravah/kernel';
import { type AddressProps } from './address';
import { type Contact } from './contact';
import { type Customer } from './customer';
import { type DuplicateGroup } from './duplicates';
import { type CustomerFacts } from './facts';
import { type LinkVerificationProps, type LinkVerificationView } from './link-verification';
import { type MergePlan } from './merge';
import { type NormalizedProfile } from './profile';
import { type Segment } from './segment';
import { type SegmentConditions } from './segment-dsl';
import { type CustomerStats } from './stats';
import {
  type ConsentPatch,
  type InvoiceId,
  type LinkVerificationId,
  type LinkVia,
  type SegmentId,
} from './types';

export interface CustomerListQuery {
  readonly organizationId: OrganizationId;
  /** Matches display name (trigram), phone or email (prefix/substring). */
  readonly search?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly isB2b?: boolean | undefined;
  readonly linked?: boolean | undefined;
  /** Merged and deleted rows are hidden unless asked for. */
  readonly includeInactive?: boolean | undefined;
  readonly page: PageRequest;
}

export interface ImportUpsertRow {
  readonly rowNumber: number;
  readonly profile: NormalizedProfile;
  /** Consent flags the file stated; on an update only these change. */
  readonly explicitConsent: ConsentPatch;
}

export interface ImportRowResult {
  readonly rowNumber: number;
  readonly action: 'created' | 'updated' | 'failed';
  readonly customerId: CustomerId | null;
  readonly error: string | null;
}

/** Correlation for events a unit of work appends (merge, link). */
export interface UnitOfWorkMeta {
  readonly actorId: UserId | null;
  readonly correlationId?: string | undefined;
}

/**
 * Port over `customers`. `upsertImport` and `merge` are units of work (SQL functions in Supabase) that
 * touch several rows and append events atomically.
 */
export interface CustomerRepository {
  /** `CustomerErrors.Duplicate` when the phone or email is taken in the organization. */
  insert(customer: Customer): AsyncResult<void>;
  findById(organizationId: OrganizationId, id: CustomerId): AsyncResult<Customer | null>;
  findByIds(organizationId: OrganizationId, ids: readonly CustomerId[]): AsyncResult<Customer[]>;
  /** Active customers holding any of the contacts. */
  findByContacts(
    organizationId: OrganizationId,
    contacts: readonly Contact[],
  ): AsyncResult<Customer[]>;
  /** Optimistic concurrency on `version`; a stale aggregate returns `CommonErrors.Conflict`. */
  save(customer: Customer): AsyncResult<Customer>;
  list(query: CustomerListQuery): AsyncResult<Page<Customer>>;
  findDuplicateGroups(organizationId: OrganizationId, limit: number): AsyncResult<DuplicateGroup[]>;
  upsertImport(
    organizationId: OrganizationId,
    rows: readonly ImportUpsertRow[],
    meta: UnitOfWorkMeta,
  ): AsyncResult<ImportRowResult[]>;
  /** Applies the plan, repoints references, re-sums stats and appends `CustomerMerged`. */
  merge(plan: MergePlan, meta: UnitOfWorkMeta): AsyncResult<Customer>;
  /** customerId -> userId for linked customers (the `CustomerUserLookup` notifications needs). */
  findUserIds(customerIds: readonly CustomerId[]): AsyncResult<ReadonlyMap<CustomerId, UserId>>;
}

export interface AddressRepository {
  /** A default address replaces the previous default of that customer. */
  insert(address: AddressProps): AsyncResult<AddressProps>;
  listForCustomer(
    organizationId: OrganizationId,
    customerId: CustomerId,
  ): AsyncResult<AddressProps[]>;
}

export interface SegmentPreview {
  readonly count: number;
  readonly sample: readonly Customer[];
}

export interface SegmentRepository {
  /** `CustomerErrors.SegmentDuplicate` when the name or key is taken. */
  insert(segment: Segment): AsyncResult<void>;
  findById(organizationId: OrganizationId, id: SegmentId): AsyncResult<Segment | null>;
  save(segment: Segment): AsyncResult<Segment>;
  /** Live segments of the organization, oldest first. */
  listForOrganization(organizationId: OrganizationId): AsyncResult<Segment[]>;
  preview(
    organizationId: OrganizationId,
    conditions: SegmentConditions,
    sampleSize: number,
  ): AsyncResult<SegmentPreview>;
  membersOf(organizationId: OrganizationId, segmentId: SegmentId): AsyncResult<CustomerId[]>;
}

export interface InvoiceIssuedFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
  readonly grandTotal: Money;
  readonly issuedAt: Date;
}

export interface InvoicePaymentFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
  readonly remaining: Money;
}

export interface InvoiceRefFact {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly invoiceId: InvoiceId;
}

export interface CreditNoteFact extends InvoiceRefFact {
  readonly creditNoteId: string;
  readonly total: Money;
}

/**
 * Port over `customer_stats` and `customer_invoice_balances`. The `record*` methods are the units of work
 * the sales event handlers call; each is idempotent, independent of delivery order (ADR-0004) and
 * re-sums the customer's stats row. A fact naming a customer the organization lacks is
 * `CustomerErrors.NotFound`; one about an invoice another organization holds is `CommonErrors.Conflict`.
 */
export interface CustomerStatsRepository {
  get(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerStats | null>;
  getMany(
    organizationId: OrganizationId,
    customerIds: readonly CustomerId[],
  ): AsyncResult<CustomerStats[]>;
  recordInvoiceIssued(fact: InvoiceIssuedFact): AsyncResult<CustomerStats>;
  recordInvoicePayment(fact: InvoicePaymentFact): AsyncResult<CustomerStats>;
  recordInvoicePaid(fact: InvoiceRefFact): AsyncResult<CustomerStats>;
  recordInvoiceVoided(fact: InvoiceRefFact): AsyncResult<CustomerStats>;
  recordCreditNote(fact: CreditNoteFact): AsyncResult<CustomerStats>;
}

/** Port: one round trip for everything rewards asks (`customers_facts` in SQL). */
export interface CustomerFactsReader {
  read(organizationId: OrganizationId, customerId: CustomerId): AsyncResult<CustomerFacts | null>;
}

export interface LinkedRef {
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
}

/** Why a confirmation was refused; reported as a value because the attempt counter must still commit. */
export const LINK_REJECTION_CODES = [
  'LINK_OTP_INVALID',
  'LINK_OTP_EXPIRED',
  'LINK_OTP_MAX_ATTEMPTS',
  'LINK_ALREADY_VERIFIED',
] as const;
export type LinkRejectionCode = (typeof LINK_REJECTION_CODES)[number];

export function isLinkRejectionCode(value: unknown): value is LinkRejectionCode {
  return typeof value === 'string' && (LINK_REJECTION_CODES as readonly string[]).includes(value);
}

export type LinkConfirmOutcome =
  | { readonly status: 'linked'; readonly linked: readonly LinkedRef[] }
  | {
      readonly status: 'rejected';
      readonly code: LinkRejectionCode;
      readonly attemptsRemaining: number;
    };

export type QrLinkOutcome =
  | { readonly outcome: 'linked' | 'already_linked'; readonly ref: LinkedRef }
  | {
      readonly outcome: 'verification_required';
      readonly ref: LinkedRef;
      /** The contact to verify; only trusted (server-side) callers ever hold it. */
      readonly contact: Contact;
    };

export interface LinkedBusiness {
  readonly organizationId: OrganizationId;
  readonly organizationSlug: string;
  readonly organizationName: string;
  readonly customerId: CustomerId;
  readonly linkedAt: Date;
}

/**
 * Port over `customer_link_verifications` and `customer_contacts_verified`. Starting and confirming are
 * SQL functions in Supabase: the rate limit, the attempt counter and the cross-organization linking must
 * each be atomic. `start` and `linkByQr` take the user id from the application server, never from the
 * caller's session (ADR-0074): whoever stores the hash knows the code.
 */
export interface LinkVerificationRepository {
  /**
   * Stores the verification (expiry capped at `OTP_TTL_SECONDS`, attempts at `MAX_OTP_ATTEMPTS`).
   * `CustomerErrors.LinkRateLimited` when the user started too many in the window;
   * `CustomerErrors.LinkNoMatch` when no organization recorded the contact on a live row. A no-match
   * start still counts toward the rate limit (stored exhausted), so probing for contacts stays bounded.
   */
  start(verification: LinkVerificationProps): AsyncResult<LinkVerificationView>;
  findById(id: LinkVerificationId): AsyncResult<LinkVerificationView | null>;
  /** Checks the code, consumes an attempt on a wrong one, links every matching row and appends events. */
  confirm(
    id: LinkVerificationId,
    userId: UserId,
    otp: string,
    meta: UnitOfWorkMeta,
  ): AsyncResult<LinkConfirmOutcome>;
  listVerifiedContacts(userId: UserId): AsyncResult<Contact[]>;
  /** Links the QR's customer when its contact is already verified by the user; else reports what to verify. */
  linkByQr(
    userId: UserId,
    customerId: CustomerId,
    via: LinkVia,
    meta: UnitOfWorkMeta,
  ): AsyncResult<QrLinkOutcome>;
  listLinkedBusinesses(userId: UserId): AsyncResult<LinkedBusiness[]>;
}

export interface OtpMessage {
  readonly contact: Contact;
  readonly otp: string;
  readonly expiresAt: Date;
  /** Shown in the message so the user knows which business's record they are verifying. */
  readonly purpose: 'link';
}

/** Port: delivers the one-time code by SMS or email. `MockContactVerificationSender` records sends. */
export interface ContactVerificationSender {
  sendOtp(message: OtpMessage): AsyncResult<void>;
}

/** Port: SHA-256 hex of a string, so the application layer stays free of runtime crypto imports. */
export interface OtpHasher {
  sha256Hex(input: string): Promise<string>;
}
