import { type Money, type Page, type Quantity } from '@pravah/kernel';
import { type CashSession } from '../domain/cash-session';
import { type CommercialContent } from '../domain/commercial';
import { type DeliveryChallan } from '../domain/challan';
import { type CreditNote } from '../domain/credit-note';
import { discountToJson, type Discount } from '../domain/discount';
import { type Invoice } from '../domain/invoice';
import { type LineTax, type PricedLine } from '../domain/line';
import { type PaymentMethod, type PaymentRecord } from '../domain/payment-record';
import { type DocumentTotals } from '../domain/pricing';
import { type Quotation } from '../domain/quotation';
import {
  type InvoiceFacts,
  type InvoiceOutstanding,
  type InvoiceSummary,
} from '../domain/read-models';
import { type RecurringInvoice } from '../domain/recurring';
import { type AppliedReward } from '../domain/redemption';
import { type SalesOrder } from '../domain/sales-order';
import { type BreakupRow } from '../domain/tax-computation';
import { type DiscountDto, type MoneyDto, type QuantityDto } from '../contracts/common';
import {
  type CashCloseDto,
  type ChallanDto,
  type CreditNoteDto,
  type DocumentLineDto,
  type InvoiceDto,
  type InvoiceFactsDto,
  type InvoiceOutstandingDto,
  type InvoicePageDto,
  type InvoiceSummaryDto,
  type PaymentDto,
  type QuotationDto,
  type RecurringInvoiceDto,
  type SalesOrderDto,
} from '../contracts/dtos';

export const moneyDto = (m: Money): MoneyDto => m.toJSON();
export const quantityDto = (q: Quantity): QuantityDto => ({ value: q.toDecimalString(), unit: q.unit });
const iso = (d: Date | null) => (d === null ? null : d.toISOString());

export function discountDto(d: Discount | null): DiscountDto | null {
  const json = discountToJson(d);
  if (json === null || d === null) return null;
  return d.kind === 'percent'
    ? { kind: 'percent', basisPoints: Number(d.basisPoints) }
    : { kind: 'flat', amount: moneyDto(d.amount) };
}

const taxDto = (t: LineTax) => ({
  taxType: t.taxType,
  rateBasisPoints: t.rateBasisPoints.toString(),
  ratePercent: t.ratePercent,
  amount: moneyDto(t.amount),
});

export const breakupDto = (b: BreakupRow) => ({
  taxType: b.taxType,
  rateBasisPoints: b.rateBasisPoints.toString(),
  ratePercent: b.ratePercent,
  taxableAmount: moneyDto(b.taxable),
  taxAmount: moneyDto(b.tax),
});

export function lineDto(l: PricedLine): DocumentLineDto {
  return {
    id: l.id,
    lineNo: l.lineNo,
    productId: l.productId,
    variantId: l.variantId,
    categoryId: l.categoryId,
    description: l.description,
    hsnSac: l.hsnSac,
    quantity: quantityDto(l.quantity),
    unitPrice: moneyDto(l.unitPrice),
    priceIncludesTax: l.priceIncludesTax,
    discount: discountDto(l.discount),
    supplyType: l.supplyType,
    taxRateBasisPoints: Number(l.taxRateBasisPoints),
    cessBasisPoints: Number(l.cessBasisPoints),
    gross: moneyDto(l.gross),
    discountAmount: moneyDto(l.discountAmount),
    taxableAmount: moneyDto(l.taxable),
    taxes: l.taxes.map(taxDto),
    taxAmount: moneyDto(l.tax),
    total: moneyDto(l.total),
  };
}

export function totalsDto(t: DocumentTotals) {
  return {
    subtotal: moneyDto(t.subtotal),
    discountTotal: moneyDto(t.discountTotal),
    taxableTotal: moneyDto(t.taxableTotal),
    taxTotal: moneyDto(t.taxTotal),
    roundOff: moneyDto(t.roundOff),
    grandTotal: moneyDto(t.grandTotal),
    taxBreakup: t.breakup.map(breakupDto),
    amountInWords: t.amountInWords,
    documentKind: t.documentKind,
    isInterState: t.isInterState,
  };
}

const rewardDto = (r: AppliedReward) => ({
  code: r.code,
  kind: r.kind,
  campaignId: r.campaignId,
  amount: moneyDto(r.amount),
  treatment: r.treatment,
  reservationId: r.reservationId,
});

export function toInvoiceDto(invoice: Invoice): InvoiceDto {
  const p = invoice.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    fiscalYear: p.fiscalYear,
    status: p.status,
    isProforma: p.isProforma,
    customerId: p.customerId,
    customer: p.customer,
    placeOfSupplyStateCode: p.placeOfSupplyStateCode,
    supplierStateCode: p.supplierStateCode,
    reverseCharge: p.reverseCharge,
    roundingPolicy: p.roundingPolicy,
    currency: p.currency,
    lines: p.lines.map(lineDto),
    billDiscount: discountDto(p.billDiscount),
    totals: totalsDto(p.totals),
    paid: moneyDto(p.paid),
    credited: moneyDto(p.credited),
    writtenOff: moneyDto(p.writtenOff),
    outstanding: moneyDto(invoice.outstanding()),
    refundDue: moneyDto(invoice.refundDue()),
    issuedAt: iso(p.issuedAt),
    issueDate: p.issueDate,
    dueAt: iso(p.dueAt),
    paymentTermsDays: p.paymentTermsDays,
    notes: p.notes,
    terms: p.terms,
    fingerprint: p.fingerprint,
    sourceType: p.source.type,
    sourceId: p.source.id,
    appliedRewards: p.appliedRewards.map(rewardDto),
    voidedAt: iso(p.voidedAt),
    voidReason: p.voidReason,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function toSummaryDto(s: InvoiceSummary): InvoiceSummaryDto {
  return {
    id: s.id,
    organizationId: s.organizationId,
    branchId: s.branchId,
    number: s.number,
    status: s.status,
    isProforma: s.isProforma,
    customerId: s.customerId,
    customerName: s.customerName,
    issuedAt: iso(s.issuedAt),
    dueAt: iso(s.dueAt),
    grandTotal: moneyDto(s.grandTotal),
    outstanding: moneyDto(s.outstanding),
    sourceType: s.sourceType,
    createdAt: s.createdAt.toISOString(),
  };
}

export function toInvoicePageDto(page: Page<InvoiceSummary>): InvoicePageDto {
  return { items: page.items.map(toSummaryDto), nextCursor: page.nextCursor };
}

export function toPaymentDto(payment: PaymentRecord): PaymentDto {
  const p = payment.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    invoiceId: p.invoiceId,
    customerId: p.customerId,
    kind: p.kind,
    method: p.method,
    amount: moneyDto(p.amount),
    refunded: moneyDto(payment.refunded()),
    unallocated: moneyDto(p.kind === 'advance' ? payment.unallocated() : p.amount.subtract(p.amount)),
    change: moneyDto(payment.change()),
    status: payment.status(),
    reference: p.reference,
    bankAccountId: p.bankAccountId,
    receivedAt: p.receivedAt.toISOString(),
    gatewayPaymentId: p.gatewayPaymentId,
    cashSessionId: p.cashSessionId,
  };
}

export function toCreditNoteDto(note: CreditNote): CreditNoteDto {
  const p = note.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    invoiceId: p.invoiceId,
    invoiceNumber: p.invoiceNumber,
    number: p.number,
    customerId: p.customerId,
    reason: p.reason,
    reverseCharge: p.reverseCharge,
    lines: p.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      kind: l.kind,
      invoiceLineId: l.invoiceLineId,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: l.quantity === null ? null : quantityDto(l.quantity),
      taxableAmount: moneyDto(l.taxable),
      taxes: l.taxes.map(taxDto),
      taxAmount: moneyDto(l.tax),
      total: moneyDto(l.total),
      restock: l.restock,
    })),
    subtotal: moneyDto(p.subtotal),
    taxTotal: moneyDto(p.taxTotal),
    total: moneyDto(p.total),
    taxBreakup: p.breakup.map(breakupDto),
    issuedAt: iso(p.issuedAt),
    issueDate: p.issueDate,
  };
}

interface CommercialProps extends CommercialContent {
  readonly id: string;
  readonly organizationId: string;
  readonly number: string | null;
  readonly currency: string;
  readonly version: number;
  readonly createdAt: Date;
}

function commercialDto(p: CommercialProps) {
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    customerId: p.customerId,
    customer: p.customer,
    placeOfSupplyStateCode: p.placeOfSupplyStateCode,
    supplierStateCode: p.supplierStateCode,
    reverseCharge: p.reverseCharge,
    currency: p.currency,
    lines: p.priced.lines.map(lineDto),
    billDiscount: discountDto(p.billDiscount),
    totals: totalsDto(p.priced.totals),
    notes: p.notes,
    terms: p.terms,
    version: p.version,
    createdAt: p.createdAt.toISOString(),
  };
}

export function toQuotationDto(quotation: Quotation): QuotationDto {
  const p = quotation.snapshot();
  return {
    ...commercialDto(p),
    status: p.status,
    validUntil: p.validUntil,
    sentAt: iso(p.sentAt),
    decidedAt: iso(p.decidedAt),
    rejectionReason: p.rejectionReason,
    convertedTo: p.convertedTo,
  };
}

export function toSalesOrderDto(order: SalesOrder): SalesOrderDto {
  const p = order.snapshot();
  return {
    ...commercialDto(p),
    status: p.status,
    quotationId: p.quotationId,
    invoiceId: p.invoiceId,
    confirmedAt: iso(p.confirmedAt),
    fulfilledAt: iso(p.fulfilledAt),
    cancelledAt: iso(p.cancelledAt),
    cancelReason: p.cancelReason,
  };
}

export function toChallanDto(challan: DeliveryChallan): ChallanDto {
  const p = challan.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    status: p.status,
    purpose: p.purpose,
    customerId: p.customerId,
    customer: p.customer,
    sourceType: p.sourceType,
    sourceId: p.sourceId,
    lines: p.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      productId: l.productId,
      variantId: l.variantId,
      description: l.description,
      hsnSac: l.hsnSac,
      quantity: quantityDto(l.quantity),
      value: l.value === null ? null : moneyDto(l.value),
    })),
    notes: p.notes,
    issueDate: p.issueDate,
    deliveredAt: iso(p.deliveredAt),
    cancelledAt: iso(p.cancelledAt),
    cancelReason: p.cancelReason,
  };
}

export function toRecurringDto(recurring: RecurringInvoice): RecurringInvoiceDto {
  const p = recurring.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    name: p.name,
    customerId: p.template.customerId,
    status: p.status,
    frequency: p.schedule.frequency,
    interval: p.schedule.interval,
    startOn: p.schedule.startOn,
    endOn: p.schedule.endOn,
    maxRuns: p.schedule.maxRuns,
    autoIssue: p.autoIssue,
    nextRunOn: p.nextRunOn,
    runCount: p.runCount,
    lastRunOn: p.lastRunOn,
    lastInvoiceId: p.lastInvoiceId,
    lineCount: p.template.lines.length,
    version: p.version,
  };
}

const methodRows = (m: ReadonlyMap<PaymentMethod, Money> | null) =>
  [...(m ?? new Map<PaymentMethod, Money>()).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([method, amount]) => ({ method, amount: moneyDto(amount) }));

export function toCashCloseDto(session: CashSession): CashCloseDto {
  const p = session.snapshot();
  return {
    id: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    status: p.status,
    openingFloat: moneyDto(p.openingFloat),
    openedAt: p.openedAt.toISOString(),
    openedBy: p.openedBy,
    closedAt: iso(p.closedAt),
    closedBy: p.closedBy,
    expected: methodRows(p.expected),
    counted: methodRows(p.counted),
    variance: methodRows(p.variance),
    varianceTotal: p.varianceTotal === null ? null : moneyDto(p.varianceTotal),
    notes: p.notes,
    version: p.version,
  };
}

export function toFactsDto(f: InvoiceFacts): InvoiceFactsDto {
  return {
    invoiceId: f.invoiceId,
    organizationId: f.organizationId,
    branchId: f.branchId,
    number: f.number,
    status: f.status,
    customerId: f.customerId,
    issuedAt: iso(f.issuedAt),
    issueDate: f.issueDate,
    dueAt: iso(f.dueAt),
    grandTotal: moneyDto(f.grandTotal),
    taxableTotal: moneyDto(f.taxableTotal),
    taxTotal: moneyDto(f.taxTotal),
    paid: moneyDto(f.paid),
    outstanding: moneyDto(f.outstanding),
    fingerprint: f.fingerprint,
    sourceType: f.sourceType,
    sourceId: f.sourceId,
    appliedRewards: f.appliedRewards.map(rewardDto),
    lines: f.lines.map((l) => ({
      lineId: l.lineId,
      productId: l.productId,
      variantId: l.variantId,
      categoryId: l.categoryId,
      description: l.description,
      quantity: quantityDto(l.quantity),
      unitPrice: moneyDto(l.unitPrice),
      taxableAmount: moneyDto(l.taxable),
      total: moneyDto(l.total),
    })),
  };
}

export function toOutstandingDto(o: InvoiceOutstanding): InvoiceOutstandingDto {
  return {
    invoiceId: o.invoiceId,
    organizationId: o.organizationId,
    number: o.number,
    customerId: o.customerId,
    status: o.status,
    grandTotal: moneyDto(o.grandTotal),
    outstanding: moneyDto(o.outstanding),
    dueAt: iso(o.dueAt),
  };
}

/** Facts of an invoice aggregate (the in-memory lookups and tests build them this way). */
export function factsOf(invoice: Invoice): InvoiceFacts {
  const p = invoice.snapshot();
  return {
    invoiceId: p.id,
    organizationId: p.organizationId,
    branchId: p.branchId,
    number: p.number,
    status: p.status,
    customerId: p.customerId,
    issuedAt: p.issuedAt,
    issueDate: p.issueDate,
    dueAt: p.dueAt,
    currency: p.currency,
    grandTotal: p.totals.grandTotal,
    taxableTotal: p.totals.taxableTotal,
    taxTotal: p.totals.taxTotal,
    paid: p.paid,
    outstanding: invoice.outstanding(),
    fingerprint: p.fingerprint,
    sourceType: p.source.type,
    sourceId: p.source.id,
    appliedRewards: p.appliedRewards,
    lines: p.lines.map((l) => ({
      lineId: l.id,
      productId: l.productId,
      variantId: l.variantId,
      categoryId: l.categoryId,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxable: l.taxable,
      total: l.total,
    })),
  };
}
