import { type ActorContext, type AsyncResult, type MoneyJson, type UnitCode } from '@pravah/kernel';

/**
 * What business mode needs from the sales module, in its vocabulary (quotations and recurring
 * invoices stay on the web dashboard). The sales package does not export a public API yet; when it
 * does, an adapter maps its use cases (`IssueInvoice`, `PosCheckout`, `GetInvoice`,
 * `VerifyQrPayload`, `OpenCashSession`/`CloseCashSession`) onto this interface in
 * `data/services.ts`, and no screen changes. Every value is JSON (money as `MoneyJson`), so reads
 * can sit in the persisted query cache.
 */

export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'overdue' | 'void';

/** Basis points for a percentage, minor units for a flat amount, as an integer string. */
export interface DiscountJson {
  readonly kind: 'percent' | 'flat';
  readonly value: string;
}

export interface InvoiceLineInput {
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly description: string;
  readonly hsnSac: string | null;
  readonly unit: UnitCode;
  /** Decimal string with at most three decimals ("1.5"). */
  readonly quantity: string;
  readonly unitPrice: MoneyJson;
  readonly taxRateBasisPoints: number;
  readonly cessBasisPoints: number;
  readonly priceIncludesTax: boolean;
  readonly discount: DiscountJson | null;
}

export interface IssueInvoiceInput {
  /** Makes a retried issue return the first invoice instead of a second one. */
  readonly idempotencyKey: string;
  readonly branchId: string;
  readonly customerId: string | null;
  readonly lines: readonly InvoiceLineInput[];
  readonly billDiscount: DiscountJson | null;
  readonly note: string | null;
}

export interface AppliedCodeInput {
  readonly code: string;
  readonly kind: 'coupon' | 'voucher';
  readonly amount: MoneyJson;
  readonly treatment: 'discount_allowed' | 'promotional_expense';
  readonly reservationId: string | null;
}

export interface TenderInput {
  readonly method: 'cash' | 'upi' | 'card';
  readonly amount: MoneyJson;
  readonly tendered: MoneyJson | null;
  readonly reference: string | null;
}

export interface PosCheckoutInput extends IssueInvoiceInput {
  readonly codes: readonly AppliedCodeInput[];
  readonly tenders: readonly TenderInput[];
  /** The counter's total: the server refuses the sale when its own pricing differs. */
  readonly expectedGrandTotal: MoneyJson;
}

export interface InvoiceLineDto {
  readonly lineNo: number;
  readonly description: string;
  readonly quantity: string;
  readonly unit: string;
  readonly unitPrice: MoneyJson;
  readonly discount: MoneyJson;
  readonly taxable: MoneyJson;
  readonly tax: MoneyJson;
  readonly total: MoneyJson;
}

export interface TaxBreakupDto {
  /** CGST, SGST, IGST, CESS. */
  readonly taxType: string;
  readonly ratePercent: string;
  readonly taxable: MoneyJson;
  readonly tax: MoneyJson;
}

export interface InvoicePaymentDto {
  readonly method: string;
  readonly amount: MoneyJson;
  readonly reference: string | null;
}

export interface InvoiceDto {
  readonly id: string;
  readonly number: string | null;
  readonly status: InvoiceStatus;
  readonly issuedAt: string | null;
  readonly branchId: string;
  readonly customerId: string | null;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly lines: readonly InvoiceLineDto[];
  readonly subtotal: MoneyJson;
  readonly discountTotal: MoneyJson;
  readonly taxableTotal: MoneyJson;
  readonly taxTotal: MoneyJson;
  readonly roundOff: MoneyJson;
  readonly grandTotal: MoneyJson;
  readonly paid: MoneyJson;
  readonly outstanding: MoneyJson;
  readonly change: MoneyJson;
  readonly breakup: readonly TaxBreakupDto[];
  readonly payments: readonly InvoicePaymentDto[];
  readonly amountInWords: string | null;
  /** The signed invoice QR (customers scan it to claim rewards). */
  readonly qrPayload: string | null;
  /** Public link to the invoice and its payment options. */
  readonly shareUrl: string | null;
  /** `upi://pay?...` for the amount outstanding, when the business has a UPI id. */
  readonly upiIntent: string | null;
}

/** What a scanned code says before the signature is checked server-side. */
export interface InvoiceQrRef {
  readonly organizationId: string;
  readonly invoiceId: string;
}

export interface MethodAmountDto {
  readonly method: 'cash' | 'upi' | 'card';
  readonly amount: MoneyJson;
}

export interface CashSessionDto {
  readonly id: string;
  readonly branchId: string;
  readonly openedAt: string;
  readonly openingFloat: MoneyJson;
  /** What the drawer and the terminals should hold now, per method, from the session's sales. */
  readonly expected: readonly MethodAmountDto[];
  readonly status: 'open' | 'closed';
}

export interface CashCloseDto {
  readonly sessionId: string;
  readonly closedAt: string;
  readonly expected: readonly MethodAmountDto[];
  readonly counted: readonly MethodAmountDto[];
  /** Counted minus expected over every method. */
  readonly variance: MoneyJson;
}

export interface SalesGateway {
  issueInvoice(input: IssueInvoiceInput, ctx: ActorContext): AsyncResult<InvoiceDto>;
  posCheckout(input: PosCheckoutInput, ctx: ActorContext): AsyncResult<InvoiceDto>;
  getInvoice(invoiceId: string, ctx: ActorContext): AsyncResult<InvoiceDto>;
  /** The invoice a scanned code points at when it has the shape of a Pravah invoice QR. */
  invoiceFromQr(scanned: string): InvoiceQrRef | null;
  getCashSession(branchId: string, ctx: ActorContext): AsyncResult<CashSessionDto | null>;
  openCashSession(
    input: { readonly branchId: string; readonly openingFloat: MoneyJson },
    ctx: ActorContext,
  ): AsyncResult<CashSessionDto>;
  closeCashSession(
    input: {
      readonly sessionId: string;
      readonly counted: readonly MethodAmountDto[];
      readonly notes: string | null;
    },
    ctx: ActorContext,
  ): AsyncResult<CashCloseDto>;
}
