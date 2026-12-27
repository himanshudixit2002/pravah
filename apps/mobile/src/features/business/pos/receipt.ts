import { Money } from '@pravah/kernel';
import { type InvoiceDto } from '../data/gateways/sales';
import { formatDateTime, quantityLabel } from '../data/format';

/** Translated labels; the builder stays pure so the text is unit-tested in both languages. */
export interface ReceiptLabels {
  readonly invoice: string;
  readonly subtotal: string;
  readonly discounts: string;
  readonly roundOff: string;
  readonly total: string;
  readonly paid: string;
  readonly change: string;
  readonly outstanding: string;
  readonly view: string;
  readonly thanks: string;
  /** Payment method names keyed by method (`cash`, `upi`, `card`, ...). */
  readonly methods: Readonly<Record<string, string>>;
}

export interface ReceiptContext {
  readonly businessName: string;
  readonly branchName: string | null;
  readonly locale: string;
  readonly timezone: string;
  readonly labels: ReceiptLabels;
}

const RULE = '------------------------------';

/**
 * The receipt as plain text for the share sheet (WhatsApp, SMS, a printer app): the issued
 * invoice's own figures, never recomputed on the phone, one "label: amount" per line so it reads
 * well in any font.
 */
export function buildReceiptText(invoice: InvoiceDto, context: ReceiptContext): string {
  const { labels, locale } = context;
  const money = (json: { amount: string; currency: string }) =>
    Money.fromJSON(json).format({ locale });
  const isZero = (json: { amount: string }) => json.amount === '0';
  const lines: string[] = [
    context.branchName === null
      ? context.businessName
      : `${context.businessName} · ${context.branchName}`,
  ];
  lines.push(`${labels.invoice} ${invoice.number ?? ''}`.trim());
  if (invoice.issuedAt !== null) {
    lines.push(formatDateTime(invoice.issuedAt, locale, context.timezone));
  }
  if (invoice.customerName !== null) lines.push(invoice.customerName);
  lines.push(RULE);
  for (const line of invoice.lines) {
    lines.push(line.description);
    lines.push(
      `  ${quantityLabel(line.quantity, line.unit)} × ${money(line.unitPrice)} = ${money(line.total)}`,
    );
  }
  lines.push(RULE);
  lines.push(`${labels.subtotal}: ${money(invoice.subtotal)}`);
  if (!isZero(invoice.discountTotal)) {
    lines.push(`${labels.discounts}: -${money(invoice.discountTotal)}`);
  }
  for (const row of invoice.breakup) {
    lines.push(`${row.taxType} ${row.ratePercent}%: ${money(row.tax)}`);
  }
  if (!isZero(invoice.roundOff)) lines.push(`${labels.roundOff}: ${money(invoice.roundOff)}`);
  lines.push(`${labels.total}: ${money(invoice.grandTotal)}`);
  for (const payment of invoice.payments) {
    const method = labels.methods[payment.method] ?? payment.method;
    lines.push(`${labels.paid} (${method}): ${money(payment.amount)}`);
  }
  if (!isZero(invoice.change)) lines.push(`${labels.change}: ${money(invoice.change)}`);
  if (!isZero(invoice.outstanding)) {
    lines.push(`${labels.outstanding}: ${money(invoice.outstanding)}`);
  }
  if (invoice.amountInWords !== null) lines.push(invoice.amountInWords);
  if (invoice.shareUrl !== null) lines.push('', `${labels.view}: ${invoice.shareUrl}`);
  lines.push('', labels.thanks);
  return lines.join('\n');
}
