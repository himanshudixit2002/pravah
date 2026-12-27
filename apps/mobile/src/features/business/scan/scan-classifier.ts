import { type InvoiceQrRef } from '../data/gateways/sales';

/** What a scanned code (that is not a Pravah link) means at the business counter. */
export type ScanKind =
  | { readonly kind: 'voucher'; readonly code: string }
  | { readonly kind: 'invoice'; readonly invoiceId: string }
  | { readonly kind: 'foreignInvoice' }
  | { readonly kind: 'product'; readonly code: string };

export interface ScanParsers {
  /** Rewards' signed voucher QR (null when rewards is not connected). */
  readonly voucherCodeFromQr: ((scanned: string) => string | null) | null;
  /** Sales' signed invoice QR (null when sales is not connected). */
  readonly invoiceFromQr: ((scanned: string) => InvoiceQrRef | null) | null;
  readonly organizationId: string;
}

/**
 * A customer's voucher QR is redeemed, an invoice QR of this business opens the invoice (one of
 * another business is refused), and anything else is looked up as a product barcode or SKU. The
 * modules own their QR formats; this only asks them in that order.
 */
export function classifyScan(scanned: string, parsers: ScanParsers): ScanKind {
  const data = scanned.trim();
  const voucher = parsers.voucherCodeFromQr?.(data) ?? null;
  if (voucher !== null) return { kind: 'voucher', code: voucher };
  const invoice = parsers.invoiceFromQr?.(data) ?? null;
  if (invoice !== null) {
    return invoice.organizationId.toLowerCase() === parsers.organizationId.toLowerCase()
      ? { kind: 'invoice', invoiceId: invoice.invoiceId }
      : { kind: 'foreignInvoice' };
  }
  return { kind: 'product', code: data };
}
