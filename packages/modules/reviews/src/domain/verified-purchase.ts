import { type CustomerId } from '@pravah/kernel';
import { type InvoiceRejectionReason } from './errors';
import { DAY_MS, VERIFIED_PURCHASE_WINDOW_DAYS, type SubjectRef } from './types';

/** Sales statuses of an invoice that record a completed sale (drafts and voided invoices do not). */
export const PURCHASE_INVOICE_STATUSES = ['issued', 'partially_paid', 'paid', 'overdue'] as const;

/**
 * What reviews needs to know about one of the reviewer's invoices. Adapters return it only when the
 * invoice belongs to the reviewed business and to a customer record linked to the reviewer
 * (`customers.user_id`); otherwise the lookup answers `null` and the invoice reads as not found, so a
 * reviewer learns nothing about invoices that are not theirs.
 */
export interface ReviewerInvoice {
  readonly invoiceId: string;
  readonly organizationId: string;
  /** The (survivor) customer record the invoice belongs to, linked to the reviewer. */
  readonly customerId: CustomerId;
  readonly status: string;
  readonly isProforma: boolean;
  readonly issuedAt: Date | null;
  /**
   * Catalog product ids on the invoice lines (lines without a product are left out), or `null` when
   * the source cannot tell; the product rule is then left to `reviews_post`, which reads the lines.
   */
  readonly productIds: readonly string[] | null;
}

export interface VerifiedPurchase {
  readonly invoiceId: string;
  readonly customerId: CustomerId;
  readonly issuedAt: Date;
}

export type PurchaseCheck =
  | { readonly eligible: true; readonly purchase: VerifiedPurchase }
  | { readonly eligible: false; readonly reason: InvoiceRejectionReason };

/** Last moment an invoice issued at `issuedAt` still verifies a purchase. */
export function purchaseWindowEnd(issuedAt: Date): Date {
  return new Date(issuedAt.getTime() + VERIFIED_PURCHASE_WINDOW_DAYS * DAY_MS);
}

/**
 * The verified-purchase badge: the reviewer's own invoice, from the reviewed business, issued (not a
 * draft, proforma or void) within the last 90 days, and for a product review an invoice that sold
 * that product. `reviews_post` applies the same rules in SQL, which is what finally decides.
 */
export function checkPurchase(
  invoice: ReviewerInvoice | null,
  subject: SubjectRef & { readonly organizationId: string },
  at: Date,
): PurchaseCheck {
  if (invoice?.organizationId !== subject.organizationId) {
    return { eligible: false, reason: 'not_found' };
  }
  const issued = (PURCHASE_INVOICE_STATUSES as readonly string[]).includes(invoice.status);
  // A future-dated invoice records a sale that has not happened yet.
  if (
    !issued ||
    invoice.isProforma ||
    invoice.issuedAt === null ||
    invoice.issuedAt.getTime() > at.getTime()
  ) {
    return { eligible: false, reason: 'not_issued' };
  }
  if (purchaseWindowEnd(invoice.issuedAt) < at) {
    return { eligible: false, reason: 'too_old' };
  }
  if (
    subject.subjectType === 'product' &&
    invoice.productIds !== null &&
    !invoice.productIds.some((id) => id.toLowerCase() === subject.subjectId.toLowerCase())
  ) {
    return { eligible: false, reason: 'product_not_on_invoice' };
  }
  return {
    eligible: true,
    purchase: {
      invoiceId: invoice.invoiceId,
      customerId: invoice.customerId,
      issuedAt: invoice.issuedAt,
    },
  };
}
