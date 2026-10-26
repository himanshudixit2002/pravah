import { type BranchId, type CustomerId, type OrganizationId } from '@pravah/kernel';
import { type LocalDate } from './local-date';
import { emptyMeasures, type DailySalesDelta, type SalesMeasures } from './measures';

/** One product (or variant) of an invoice, summed over the invoice's lines. */
export interface InvoiceLineFact {
  readonly productId: string;
  readonly variantId: string | null;
  /** The line description at sale time; read models keep ids, this is only a display hint. */
  readonly label: string;
  readonly unit: string;
  readonly quantityScaled: bigint;
  /** Line totals including tax, in the invoice currency. */
  readonly revenue: bigint;
}

/** What reporting keeps about an issued invoice: everything needed to reverse it on void. */
export interface InvoiceFactInput {
  readonly organizationId: OrganizationId;
  readonly invoiceId: string;
  readonly branchId: BranchId | null;
  readonly customerId: CustomerId | null;
  readonly day: LocalDate;
  readonly dueDay: LocalDate | null;
  readonly currency: string;
  readonly subtotal: bigint;
  readonly discount: bigint;
  readonly tax: bigint;
  readonly total: bigint;
  readonly lines: readonly InvoiceLineFact[];
}

/**
 * The projection state of one invoice. Events may arrive in any order (at-least-once delivery,
 * retries, concurrent workers), so the fact is created by whichever arrives first: `issue` stays
 * `null` until `InvoiceIssued` is seen. The invoice counts in the aggregates exactly while it is
 * issued and not voided, whatever the order the two facts were learnt in.
 */
export interface InvoiceFactState {
  readonly organizationId: OrganizationId;
  readonly invoiceId: string;
  readonly issue: InvoiceFactInput | null;
  readonly voided: boolean;
  /** Payments and credit notes recorded against the invoice (for receivables ageing). */
  readonly settled: bigint;
}

export function isCounted(fact: InvoiceFactState): boolean {
  return fact.issue !== null && !fact.voided;
}

export function invoiceStub(organizationId: OrganizationId, invoiceId: string): InvoiceFactState {
  return { organizationId, invoiceId, issue: null, voided: false, settled: 0n };
}

/** Outstanding amount of a counted invoice; zero for anything not (or no longer) counted. */
export function outstandingOf(fact: InvoiceFactState): bigint {
  if (!isCounted(fact) || fact.issue === null) return 0n;
  const outstanding = fact.issue.total - fact.settled;
  return outstanding > 0n ? outstanding : 0n;
}

/** The minimal shape of an `InvoiceIssued` line that line aggregation needs. */
export interface InvoiceLineLike {
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly description: string;
  readonly quantity: { readonly scaled: string; readonly unit: string };
  readonly total: { readonly amount: string };
}

/**
 * Groups lines by product and variant. Free-text lines without a product feed the invoice totals
 * but not the product ranking.
 */
export function aggregateInvoiceLines(lines: readonly InvoiceLineLike[]): InvoiceLineFact[] {
  const byKey = new Map<string, InvoiceLineFact>();
  for (const line of lines) {
    if (line.productId === null) continue;
    const key = `${line.productId}|${line.variantId ?? ''}`;
    const existing = byKey.get(key);
    const quantity = BigInt(line.quantity.scaled);
    const revenue = BigInt(line.total.amount);
    byKey.set(
      key,
      existing === undefined
        ? {
            productId: line.productId,
            variantId: line.variantId,
            label: line.description,
            unit: line.quantity.unit,
            quantityScaled: quantity,
            revenue,
          }
        : {
            ...existing,
            quantityScaled: existing.quantityScaled + quantity,
            revenue: existing.revenue + revenue,
          },
    );
  }
  return [...byKey.values()];
}

export interface ProductSalesDelta {
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly day: LocalDate;
  readonly productId: string;
  readonly variantId: string | null;
  readonly label: string;
  readonly unit: string;
  readonly currency: string;
  readonly quantityScaled: bigint;
  readonly revenue: bigint;
}

export interface CustomerSalesDelta {
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly day: LocalDate;
  readonly customerId: CustomerId;
  readonly currency: string;
  readonly revenue: bigint;
  readonly invoiceCount: number;
}

/** The platform-wide part of an invoice (GMV and invoice volume). */
export interface PlatformInvoiceDelta {
  readonly day: LocalDate;
  readonly currency: string;
  readonly invoices: number;
  readonly gmv: bigint;
}

export interface InvoiceContribution {
  readonly daily: DailySalesDelta;
  readonly products: readonly ProductSalesDelta[];
  readonly customer: CustomerSalesDelta | null;
  readonly platform: PlatformInvoiceDelta;
}

/** What a counted invoice adds to the aggregates (`sign` 1) or takes away when voided (-1). */
export function invoiceContribution(issue: InvoiceFactInput, sign: 1 | -1): InvoiceContribution {
  const s = BigInt(sign);
  const base = { organizationId: issue.organizationId, branchId: issue.branchId, day: issue.day };
  const measures: SalesMeasures = {
    ...emptyMeasures(),
    invoiceCount: sign,
    subtotal: s * issue.subtotal,
    discount: s * issue.discount,
    tax: s * issue.tax,
    total: s * issue.total,
  };
  return {
    daily: { ...base, currency: issue.currency, measures },
    products: issue.lines.map((line) => ({
      ...base,
      productId: line.productId,
      variantId: line.variantId,
      label: line.label,
      unit: line.unit,
      currency: issue.currency,
      quantityScaled: s * line.quantityScaled,
      revenue: s * line.revenue,
    })),
    customer:
      issue.customerId === null
        ? null
        : {
            ...base,
            customerId: issue.customerId,
            currency: issue.currency,
            revenue: s * issue.total,
            invoiceCount: sign,
          },
    platform: { day: issue.day, currency: issue.currency, invoices: sign, gmv: s * issue.total },
  };
}

// -----------------------------------------------------------------------------------------------
// Adjustments: money events that reference a sales document but do not carry its branch
// -----------------------------------------------------------------------------------------------

export const ADJUSTMENT_KINDS = ['payment', 'credit_note', 'refund'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

/** Sales documents whose branch reporting learns from their own events. */
export const DOCUMENT_TYPES = ['invoice', 'order'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export interface SalesAdjustmentInput {
  readonly organizationId: OrganizationId;
  readonly kind: AdjustmentKind;
  /** `null` for references reporting never sees a document for (a storefront checkout). */
  readonly documentType: DocumentType | null;
  readonly documentId: string | null;
  readonly day: LocalDate;
  readonly currency: string;
  readonly amount: bigint;
  /** Credit notes only: the value before tax. */
  readonly taxable: bigint;
  /** Payments only: cash, upi, card, ... */
  readonly method: string | null;
}

/**
 * The daily-sales measures of an adjustment. Payments are collections (and per method), credit
 * notes reduce net sales, refunds are money paid back.
 */
export function adjustmentMeasures(
  adjustment: SalesAdjustmentInput,
  sign: 1 | -1 = 1,
): SalesMeasures {
  const amount = BigInt(sign) * adjustment.amount;
  switch (adjustment.kind) {
    case 'payment':
      return {
        ...emptyMeasures(),
        collected: amount,
        collectedByMethod: { [adjustment.method ?? 'other']: amount },
      };
    case 'credit_note':
      return {
        ...emptyMeasures(),
        creditNotes: amount,
        creditNotesTaxable: BigInt(sign) * adjustment.taxable,
      };
    case 'refund':
      return { ...emptyMeasures(), refunds: amount };
  }
}

/** Payments and credit notes against an invoice reduce what the customer still owes. */
export function settlesInvoice(adjustment: SalesAdjustmentInput): boolean {
  return (
    adjustment.documentType === 'invoice' &&
    (adjustment.kind === 'payment' || adjustment.kind === 'credit_note')
  );
}
