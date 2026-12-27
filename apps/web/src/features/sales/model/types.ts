import { type MoneyJson, type UnitCode } from '@pravah/kernel';

/**
 * View models of the sales surfaces. They mirror the sales module's contract DTOs field for field
 * (`packages/modules/sales/src/contracts/dtos.ts`), so wiring the module is a pass-through in the
 * gateway (`server/gateway.ts`) and nothing else changes. Money is `MoneyJson` (minor units as a
 * string), dates are ISO strings, quantities are decimal strings with a unit.
 */

export const INVOICE_STATUSES = [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'void',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Statuses with something left to collect (aging, reminders, record payment). */
export const COLLECTIBLE_STATUSES: readonly InvoiceStatus[] = ['issued', 'partially_paid', 'overdue'];

export const INVOICE_SOURCE_TYPES = [
  'manual',
  'quotation',
  'sales_order',
  'order',
  'pos',
  'recurring',
  'proforma',
  'late_fee',
] as const;
export type InvoiceSourceType = (typeof INVOICE_SOURCE_TYPES)[number];

/** Same vocabulary as the events catalog's payment methods; `credit` is never a tender. */
export const PAYMENT_METHODS = [
  'cash',
  'upi',
  'card',
  'netbanking',
  'wallet',
  'bank_transfer',
  'cheque',
  'other',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const SUPPLY_TYPES = ['taxable', 'exempt', 'nil_rated', 'non_gst'] as const;
export type SupplyType = (typeof SUPPLY_TYPES)[number];

export const TAX_HEADS = ['CGST', 'SGST', 'IGST', 'CESS', 'VAT', 'NONE'] as const;
export type TaxHead = (typeof TAX_HEADS)[number];

export const SHARE_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export type ShareChannel = (typeof SHARE_CHANNELS)[number];

export interface QuantityView {
  /** Decimal with at most three places: "1.5". */
  readonly value: string;
  readonly unit: UnitCode;
}

export type DiscountView =
  | { readonly kind: 'percent'; readonly basisPoints: number }
  | { readonly kind: 'flat'; readonly amount: MoneyJson };

export interface TaxComponentView {
  readonly taxType: TaxHead;
  readonly rateBasisPoints: string;
  readonly ratePercent: string;
  readonly amount: MoneyJson;
}

export interface BreakupRowView {
  readonly taxType: TaxHead;
  readonly rateBasisPoints: string;
  readonly ratePercent: string;
  readonly taxableAmount: MoneyJson;
  readonly taxAmount: MoneyJson;
}

export interface AddressView {
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly stateCode: string | null;
  readonly pincode: string | null;
  readonly country: string;
}

export interface CustomerSnapshotView {
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly address: AddressView | null;
}

export interface DocumentLineView {
  readonly id: string;
  readonly lineNo: number;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly categoryId: string | null;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly quantity: QuantityView;
  readonly unitPrice: MoneyJson;
  readonly priceIncludesTax: boolean;
  readonly discount: DiscountView | null;
  readonly supplyType: SupplyType;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly gross: MoneyJson;
  readonly discountAmount: MoneyJson;
  readonly taxableAmount: MoneyJson;
  readonly taxes: readonly TaxComponentView[];
  readonly taxAmount: MoneyJson;
  readonly total: MoneyJson;
}

export interface DocumentTotalsView {
  readonly subtotal: MoneyJson;
  readonly discountTotal: MoneyJson;
  readonly taxableTotal: MoneyJson;
  readonly taxTotal: MoneyJson;
  readonly roundOff: MoneyJson;
  readonly grandTotal: MoneyJson;
  readonly taxBreakup: readonly BreakupRowView[];
  readonly amountInWords: string;
  readonly documentKind: 'tax_invoice' | 'bill_of_supply';
  readonly isInterState: boolean;
}

export interface AppliedRewardView {
  readonly code: string;
  readonly kind: 'coupon' | 'voucher';
  readonly campaignId: string | null;
  readonly amount: MoneyJson;
  readonly treatment: 'discount_allowed' | 'promotional_expense';
  readonly reservationId: string;
}

export interface InvoiceView {
  readonly id: string;
  readonly organizationId: string;
  readonly branchId: string | null;
  readonly number: string | null;
  readonly fiscalYear: string | null;
  readonly status: InvoiceStatus;
  readonly isProforma: boolean;
  readonly customerId: string | null;
  readonly customer: CustomerSnapshotView | null;
  readonly placeOfSupplyStateCode: string;
  readonly supplierStateCode: string;
  readonly reverseCharge: boolean;
  readonly roundingPolicy: 'line' | 'invoice';
  readonly currency: string;
  readonly lines: readonly DocumentLineView[];
  readonly billDiscount: DiscountView | null;
  readonly totals: DocumentTotalsView;
  readonly paid: MoneyJson;
  readonly credited: MoneyJson;
  readonly writtenOff: MoneyJson;
  readonly outstanding: MoneyJson;
  readonly refundDue: MoneyJson;
  readonly issuedAt: string | null;
  readonly issueDate: string | null;
  readonly dueAt: string | null;
  readonly paymentTermsDays: number | null;
  readonly notes: string | null;
  readonly terms: string | null;
  readonly fingerprint: string | null;
  readonly sourceType: InvoiceSourceType;
  readonly sourceId: string | null;
  readonly appliedRewards: readonly AppliedRewardView[];
  readonly voidedAt: string | null;
  readonly voidReason: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface InvoiceSummaryView {
  readonly id: string;
  readonly number: string | null;
  readonly status: InvoiceStatus;
  readonly isProforma: boolean;
  readonly customerId: string | null;
  readonly customerName: string | null;
  readonly issuedAt: string | null;
  readonly dueAt: string | null;
  readonly grandTotal: MoneyJson;
  readonly outstanding: MoneyJson;
  readonly sourceType: InvoiceSourceType;
  readonly createdAt: string;
}

export interface PageView<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface PaymentView {
  readonly id: string;
  readonly invoiceId: string | null;
  readonly customerId: string | null;
  readonly kind: 'payment' | 'advance' | 'allocation' | 'voucher';
  readonly method: PaymentMethod | 'credit';
  readonly amount: MoneyJson;
  readonly refunded: MoneyJson;
  readonly change: MoneyJson;
  readonly status: 'recorded' | 'partially_refunded' | 'refunded';
  readonly reference: string | null;
  readonly receivedAt: string;
}

export interface CreditNoteLineView {
  readonly id: string;
  readonly lineNo: number;
  readonly kind: 'return' | 'adjustment' | 'rounding';
  readonly invoiceLineId: string | null;
  readonly description: string;
  readonly quantity: QuantityView | null;
  readonly taxableAmount: MoneyJson;
  readonly taxAmount: MoneyJson;
  readonly total: MoneyJson;
  readonly restock: boolean;
}

export interface CreditNoteView {
  readonly id: string;
  readonly invoiceId: string;
  readonly invoiceNumber: string;
  readonly number: string | null;
  readonly customerId: string | null;
  readonly reason: string;
  readonly lines: readonly CreditNoteLineView[];
  readonly subtotal: MoneyJson;
  readonly taxTotal: MoneyJson;
  readonly total: MoneyJson;
  readonly issuedAt: string | null;
  readonly issueDate: string | null;
}

export const QUOTATION_STATUSES = [
  'draft',
  'sent',
  'accepted',
  'rejected',
  'expired',
  'converted',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const SALES_ORDER_STATUSES = ['draft', 'confirmed', 'fulfilled', 'cancelled'] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];

/** The commercial documents before an invoice (quotations, sales orders). */
export interface CommercialDocumentView {
  readonly id: string;
  readonly number: string | null;
  readonly customerId: string | null;
  readonly customer: CustomerSnapshotView | null;
  readonly placeOfSupplyStateCode: string;
  readonly reverseCharge: boolean;
  readonly currency: string;
  readonly lines: readonly DocumentLineView[];
  readonly billDiscount: DiscountView | null;
  readonly totals: DocumentTotalsView;
  readonly notes: string | null;
  readonly terms: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export interface QuotationView extends CommercialDocumentView {
  readonly status: QuotationStatus;
  readonly validUntil: string | null;
  readonly sentAt: string | null;
  readonly decidedAt: string | null;
  readonly rejectionReason: string | null;
  readonly convertedTo: { readonly type: 'sales_order' | 'invoice'; readonly id: string } | null;
}

export interface SalesOrderView extends CommercialDocumentView {
  readonly status: SalesOrderStatus;
  readonly quotationId: string | null;
  readonly invoiceId: string | null;
  readonly confirmedAt: string | null;
  readonly fulfilledAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
}

export const RECURRING_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];
export const RECURRING_STATUSES = ['active', 'paused', 'ended'] as const;
export type RecurringStatus = (typeof RECURRING_STATUSES)[number];

export interface RecurringInvoiceView {
  readonly id: string;
  readonly name: string;
  readonly customerId: string;
  readonly status: RecurringStatus;
  readonly frequency: RecurringFrequency;
  readonly interval: number;
  readonly startOn: string;
  readonly endOn: string | null;
  readonly maxRuns: number | null;
  readonly autoIssue: boolean;
  readonly nextRunOn: string | null;
  readonly runCount: number;
  readonly lastRunOn: string | null;
  readonly lastInvoiceId: string | null;
  readonly lineCount: number;
  readonly version: number;
}

export const CHALLAN_PURPOSES = [
  'supply_on_approval',
  'job_work',
  'delivery',
  'sales_return',
  'other',
] as const;
export type ChallanPurpose = (typeof CHALLAN_PURPOSES)[number];

export interface ChallanView {
  readonly id: string;
  readonly number: string | null;
  readonly status: 'issued' | 'delivered' | 'cancelled';
  readonly purpose: ChallanPurpose;
  readonly sourceType: 'sales_order' | 'invoice' | null;
  readonly sourceId: string | null;
  readonly issueDate: string | null;
}

/** What the paper invoice's signed QR encodes, and the link it opens. */
export interface QrPayloadView {
  readonly token: string;
  readonly link: string;
}

export interface UpiIntentView {
  readonly uri: string;
  readonly amount: MoneyJson;
  readonly reference: string;
}
