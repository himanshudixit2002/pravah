import {
  CommonErrors,
  type Money,
  err,
  ok,
  type DomainError,
  type Id,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { BillingErrors } from './errors';

export type BillingInvoiceId = Id<'BillingInvoiceId'>;
export type SubscriptionId = Id<'SubscriptionId'>;
export type PaymentId = Id<'PaymentId'>;
export type FileId = Id<'FileId'>;

export const BILLING_INVOICE_STATUSES = ['draft', 'due', 'paid', 'void'] as const;
export type BillingInvoiceStatus = (typeof BILLING_INVOICE_STATUSES)[number];

/** Platform fees attract GST at 18% (SAC 9983). Mirrored by `billing_tax_minor` in SQL. */
export const PLATFORM_GST_BASIS_POINTS = 1800n;

/** Document series for platform invoices: `app.next_document_number(org, 'platform_invoice', fy, 'PRV')`. */
export const PLATFORM_INVOICE_SERIES = 'platform_invoice';
export const PLATFORM_INVOICE_PREFIX = 'PRV';

export function platformTax(amount: Money): Money {
  return amount.multiplyRational(PLATFORM_GST_BASIS_POINTS, 10_000n, 'HALF_UP');
}

/** What a subscription command wants invoiced; the repository assigns id, number and timestamps. */
export interface BillingInvoiceDraft {
  readonly organizationId: OrganizationId;
  readonly subscriptionId: SubscriptionId;
  readonly kind: 'subscription' | 'proration';
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly amount: Money;
  readonly tax: Money;
  readonly total: Money;
  readonly dueAt: Date;
}

export function draftInvoice(
  input: Omit<BillingInvoiceDraft, 'tax' | 'total'>,
): BillingInvoiceDraft {
  const tax = platformTax(input.amount);
  return { ...input, tax, total: input.amount.add(tax) };
}

/** What the business owes the platform for one period (or one proration). Financial: never deleted. */
export interface BillingInvoice {
  readonly id: BillingInvoiceId;
  readonly organizationId: OrganizationId;
  readonly subscriptionId: SubscriptionId;
  readonly number: string;
  readonly kind: 'subscription' | 'proration';
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly amount: Money;
  readonly tax: Money;
  readonly total: Money;
  readonly status: BillingInvoiceStatus;
  readonly dueAt: Date;
  readonly paidAt: Date | null;
  readonly paymentId: PaymentId | null;
  readonly pdfFileId: FileId | null;
  readonly createdAt: Date;
  readonly version: number;
}

const INVOICE_TRANSITIONS: Readonly<
  Record<
    BillingInvoiceStatus,
    Readonly<Partial<Record<'issue' | 'pay' | 'void', BillingInvoiceStatus>>>
  >
> = {
  draft: { issue: 'due', void: 'void' },
  due: { pay: 'paid', void: 'void' },
  paid: {},
  void: {},
};

export function canTransitionInvoice(
  from: BillingInvoiceStatus,
  event: 'issue' | 'pay' | 'void',
): boolean {
  return INVOICE_TRANSITIONS[from][event] !== undefined;
}

export interface PaymentApplication {
  readonly paymentId: PaymentId;
  readonly amount: Money;
  readonly paidAt: Date;
}

/**
 * Marks an invoice paid. A repeat of the same payment is a no-op (webhooks deliver at least once); a
 * different payment on a paid invoice is an error the caller must look at.
 */
export function applyPayment(
  invoice: BillingInvoice,
  payment: PaymentApplication,
): Result<{ readonly invoice: BillingInvoice; readonly changed: boolean }, DomainError> {
  if (invoice.status === 'paid') {
    return invoice.paymentId === payment.paymentId
      ? ok({ invoice, changed: false })
      : err(
          BillingErrors.InvoiceAlreadyPaid({ invoiceId: invoice.id, paymentId: invoice.paymentId }),
        );
  }
  if (!canTransitionInvoice(invoice.status, 'pay')) {
    return err(
      CommonErrors.InvalidStateTransition({
        from: invoice.status,
        event: 'pay',
        aggregate: 'billing_invoice',
      }),
    );
  }
  if (
    !payment.amount.currency.equals(invoice.total.currency) ||
    payment.amount.lessThan(invoice.total)
  ) {
    return err(
      BillingErrors.PaymentAmountMismatch({
        expected: invoice.total.toJSON(),
        received: payment.amount.toJSON(),
      }),
    );
  }
  return ok({
    invoice: {
      ...invoice,
      status: 'paid',
      paidAt: payment.paidAt,
      paymentId: payment.paymentId,
      version: invoice.version + 1,
    },
    changed: true,
  });
}

export function voidInvoice(invoice: BillingInvoice): Result<BillingInvoice, DomainError> {
  if (!canTransitionInvoice(invoice.status, 'void')) {
    return err(
      CommonErrors.InvalidStateTransition({
        from: invoice.status,
        event: 'void',
        aggregate: 'billing_invoice',
      }),
    );
  }
  return ok({ ...invoice, status: 'void', version: invoice.version + 1 });
}
