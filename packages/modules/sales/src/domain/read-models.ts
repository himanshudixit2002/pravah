import {
  type BranchId,
  type CustomerId,
  type Money,
  type OrganizationId,
  type PageRequest,
  type Quantity,
} from '@pravah/kernel';
import { type CustomerSnapshot } from './customer-snapshot';
import { type IsoDate } from './dates';
import { type InvoiceSourceType } from './invoice';
import { type InvoiceStatus } from './invoice-status';
import { type AppliedReward } from './redemption';
import { type SentReminder } from './reminders';

/** One row of an invoice list (dashboard, customer account). */
export interface InvoiceSummary {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly number: string | null;
  readonly status: InvoiceStatus;
  readonly isProforma: boolean;
  readonly customerId: CustomerId | null;
  readonly customerName: string | null;
  readonly issuedAt: Date | null;
  readonly dueAt: Date | null;
  readonly grandTotal: Money;
  readonly outstanding: Money;
  readonly sourceType: InvoiceSourceType;
  readonly createdAt: Date;
}

export interface InvoiceListQuery {
  readonly organizationId: OrganizationId;
  readonly statuses: readonly InvoiceStatus[] | null;
  readonly customerId: CustomerId | null;
  readonly branchId: BranchId | null;
  /** The caller's branch scope (null = every branch). */
  readonly branchScope: readonly BranchId[] | null;
  readonly isProforma: boolean | null;
  readonly issuedFrom: Date | null;
  readonly issuedTo: Date | null;
  /** Number or customer name fragment. */
  readonly search: string | null;
  readonly page: PageRequest;
}

export interface MyInvoiceQuery {
  readonly organizationId: OrganizationId | null;
  readonly page: PageRequest;
}

/** Invoice facts other modules rely on (rewards claims, orders linking, reviews). */
export interface InvoiceFactsLine {
  readonly lineId: string;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly categoryId: string | null;
  readonly description: string;
  readonly quantity: Quantity;
  readonly unitPrice: Money;
  readonly taxable: Money;
  readonly total: Money;
}

export interface InvoiceFacts {
  readonly invoiceId: string;
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly number: string | null;
  readonly status: InvoiceStatus;
  readonly customerId: CustomerId | null;
  readonly issuedAt: Date | null;
  readonly issueDate: IsoDate | null;
  readonly dueAt: Date | null;
  readonly currency: string;
  readonly grandTotal: Money;
  readonly taxableTotal: Money;
  readonly taxTotal: Money;
  readonly paid: Money;
  readonly outstanding: Money;
  readonly fingerprint: string | null;
  readonly sourceType: InvoiceSourceType;
  readonly sourceId: string | null;
  readonly appliedRewards: readonly AppliedReward[];
  readonly lines: readonly InvoiceFactsLine[];
}

/** What payments needs to create a payment link for an invoice. */
export interface InvoiceOutstanding {
  readonly invoiceId: string;
  readonly organizationId: OrganizationId;
  readonly number: string | null;
  readonly customerId: CustomerId | null;
  readonly status: InvoiceStatus;
  readonly currency: string;
  readonly grandTotal: Money;
  readonly outstanding: Money;
  readonly dueAt: Date | null;
}

/** Reviews' verified-purchase check: the invoice belongs to a customer row linked to the user. */
export interface PurchaseOwnership {
  readonly invoiceId: string;
  readonly organizationId: OrganizationId;
  readonly customerId: CustomerId;
  readonly status: InvoiceStatus;
  readonly issuedAt: Date | null;
}

/** An unpaid invoice the reminder job looks at, with what was already sent. */
export interface ReminderCandidate {
  readonly organizationId: OrganizationId;
  readonly invoiceId: string;
  readonly number: string;
  readonly customerId: CustomerId | null;
  readonly customer: CustomerSnapshot | null;
  readonly status: InvoiceStatus;
  readonly dueAt: Date;
  readonly outstanding: Money;
  readonly timezone: string;
  readonly sent: readonly SentReminder[];
}
