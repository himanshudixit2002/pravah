import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the sales context. SQL functions raise `'<CODE>: message'` and the Supabase
 * adapters map the leading code back to these factories, so one list serves TypeScript and SQL.
 */
export const SalesErrors = {
  InvoiceNotFound: defineError('SALES_INVOICE_NOT_FOUND', 'Invoice not found'),
  InvoiceNotDraft: defineError(
    'SALES_INVOICE_NOT_DRAFT',
    'Only draft invoices can be edited or issued; issued invoices change only through payments, credit notes or void',
  ),
  InvoiceNotOpen: defineError(
    'SALES_INVOICE_NOT_OPEN',
    'This invoice is not open for payments (it is a draft or void)',
  ),
  InvoiceEmpty: defineError('SALES_INVOICE_EMPTY', 'Add at least one line'),
  TotalsInvalid: defineError(
    'SALES_TOTALS_INVALID',
    'The document totals do not add up to its lines',
  ),
  LineInvalid: defineError('SALES_LINE_INVALID', 'A line is invalid'),
  DiscountInvalid: defineError('SALES_DISCOUNT_INVALID', 'The discount is invalid'),
  CurrencyMismatch: defineError('SALES_CURRENCY_MISMATCH', 'Every amount must use one currency'),
  PlaceOfSupplyRequired: defineError(
    'SALES_PLACE_OF_SUPPLY_REQUIRED',
    'Set the place of supply (the customer state) or the business state code',
  ),
  ProformaNotIssuable: defineError(
    'SALES_PROFORMA_NOT_ISSUABLE',
    'A proforma invoice is converted into a tax invoice, never issued itself',
  ),
  PaymentExceedsOutstanding: defineError(
    'SALES_PAYMENT_EXCEEDS_OUTSTANDING',
    'The amount is more than what is outstanding on this invoice',
  ),
  AmountInvalid: defineError('SALES_AMOUNT_INVALID', 'Enter an amount greater than zero'),
  NothingOutstanding: defineError('SALES_NOTHING_OUTSTANDING', 'Nothing is outstanding'),
  InvoiceHasPayments: defineError(
    'SALES_INVOICE_HAS_PAYMENTS',
    'Payments were received on this invoice: refund them and issue a credit note instead of voiding',
  ),
  InvoiceHasCredits: defineError(
    'SALES_INVOICE_HAS_CREDITS',
    'Credit notes or write-offs exist on this invoice, so it can no longer be voided',
  ),
  IdempotencyKeyReused: defineError(
    'SALES_IDEMPOTENCY_KEY_REUSED',
    'This idempotency key was already used for a different request',
  ),
  CreditNoteExceedsInvoice: defineError(
    'SALES_CREDIT_NOTE_EXCEEDS_INVOICE',
    'Credit notes cannot exceed the invoice total less earlier credits and write-offs',
  ),
  CreditNoteLineInvalid: defineError(
    'SALES_CREDIT_NOTE_LINE_INVALID',
    'A returned line does not match the invoice or exceeds what is left to return',
  ),
  CreditNoteNotFound: defineError('SALES_CREDIT_NOTE_NOT_FOUND', 'Credit note not found'),
  QuotationNotFound: defineError('SALES_QUOTATION_NOT_FOUND', 'Quotation not found'),
  QuotationExpired: defineError('SALES_QUOTATION_EXPIRED', 'This quotation has expired'),
  SalesOrderNotFound: defineError('SALES_ORDER_NOT_FOUND', 'Sales order not found'),
  ChallanNotFound: defineError('SALES_CHALLAN_NOT_FOUND', 'Delivery challan not found'),
  RecurringNotFound: defineError('SALES_RECURRING_NOT_FOUND', 'Recurring invoice not found'),
  ScheduleInvalid: defineError('SALES_SCHEDULE_INVALID', 'The schedule is invalid'),
  AlreadyConverted: defineError(
    'SALES_ALREADY_CONVERTED',
    'This document was already converted',
  ),
  PaymentNotFound: defineError('SALES_PAYMENT_NOT_FOUND', 'Payment not found'),
  AdvanceExceeded: defineError(
    'SALES_ADVANCE_EXCEEDED',
    'The amount is more than what is left of this advance',
  ),
  AdvanceCustomerMismatch: defineError(
    'SALES_ADVANCE_CUSTOMER_MISMATCH',
    'An advance can only be allocated to an invoice of the same customer',
  ),
  RefundExceedsPayment: defineError(
    'SALES_REFUND_EXCEEDS_PAYMENT',
    'The refund is more than what is left of the payment',
  ),
  CashSessionNotFound: defineError('SALES_CASH_SESSION_NOT_FOUND', 'Cash session not found'),
  CashSessionAlreadyOpen: defineError(
    'SALES_CASH_SESSION_ALREADY_OPEN',
    'A cash session is already open for this branch',
  ),
  CashSessionNotOpen: defineError(
    'SALES_CASH_SESSION_NOT_OPEN',
    'Open the cash register for this branch first',
  ),
  TenderInvalid: defineError(
    'SALES_TENDER_INVALID',
    'The payments do not match the bill: check the amounts and the cash tendered',
  ),
  CreditRequiresCustomer: defineError(
    'SALES_CREDIT_REQUIRES_CUSTOMER',
    'Select a customer to leave part of the bill unpaid',
  ),
  CustomerNotFound: defineError('SALES_CUSTOMER_NOT_FOUND', 'Customer not found'),
  ProductNotFound: defineError('SALES_PRODUCT_NOT_FOUND', 'Product not found or retired'),
  QrInvalid: defineError('SALES_QR_INVALID', 'This QR code is not a valid Pravah invoice code'),
  QrMismatch: defineError(
    'SALES_QR_MISMATCH',
    'This QR code does not match the invoice (it may have been voided or edited)',
  ),
  UpiInvalid: defineError('SALES_UPI_INVALID', 'The UPI payment details are invalid'),
  RedemptionRejected: defineError(
    'SALES_REDEMPTION_REJECTED',
    'This coupon or voucher cannot be used',
  ),
  ShareRecipientRequired: defineError(
    'SALES_SHARE_RECIPIENT_REQUIRED',
    'Give an email address or phone number to share with',
  ),
  /** Raised by inventory inside the issue transaction; same code as `@pravah/inventory`. */
  InsufficientStock: defineError('INSUFFICIENT_STOCK', 'Not enough stock for this sale'),
} as const;

export type SalesErrorCode = (typeof SalesErrors)[keyof typeof SalesErrors]['code'];
