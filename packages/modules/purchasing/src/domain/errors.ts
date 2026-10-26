import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the purchasing context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 */
export const PurchasingErrors = {
  VendorNotFound: defineError('PURCHASING_VENDOR_NOT_FOUND', 'Vendor not found'),
  VendorArchived: defineError('PURCHASING_VENDOR_ARCHIVED', 'This vendor is archived'),
  VendorGstinTaken: defineError(
    'PURCHASING_VENDOR_GSTIN_TAKEN',
    'Another vendor already uses this GSTIN',
  ),
  InvalidGstin: defineError('PURCHASING_INVALID_GSTIN', 'Enter a valid 15-character GSTIN'),
  InvalidBankDetails: defineError(
    'PURCHASING_INVALID_BANK_DETAILS',
    'Check the account number, IFSC and UPI ID',
  ),
  StateCodeRequired: defineError(
    'PURCHASING_STATE_CODE_REQUIRED',
    'Set the GST state of your business before recording taxed purchases',
  ),
  ProductNotFound: defineError('PURCHASING_PRODUCT_NOT_FOUND', 'Product not found'),
  NotStockable: defineError(
    'PURCHASING_NOT_STOCKABLE',
    'Services cannot be ordered or received as stock; bill them as expenses',
  ),
  LocationNotFound: defineError('PURCHASING_LOCATION_NOT_FOUND', 'Location not found'),
  EmptyDocument: defineError('PURCHASING_EMPTY_DOCUMENT', 'Add at least one line'),
  CurrencyMismatch: defineError(
    'PURCHASING_CURRENCY_MISMATCH',
    'Every amount on a document must use the same currency',
  ),
  TotalsMismatch: defineError(
    'PURCHASING_TOTALS_MISMATCH',
    'The document totals do not add up to its lines',
  ),
  PurchaseOrderNotFound: defineError('PURCHASING_PO_NOT_FOUND', 'Purchase order not found'),
  PurchaseOrderNotEditable: defineError(
    'PURCHASING_PO_NOT_EDITABLE',
    'Only draft purchase orders can be edited',
  ),
  PurchaseOrderNotReceivable: defineError(
    'PURCHASING_PO_NOT_RECEIVABLE',
    'Send the purchase order before receiving goods against it',
  ),
  LineNotFound: defineError('PURCHASING_LINE_NOT_FOUND', 'Document line not found'),
  OverReceipt: defineError(
    'PURCHASING_OVER_RECEIPT',
    'You are receiving more than is still open on the purchase order',
  ),
  ReceiptNotFound: defineError('PURCHASING_RECEIPT_NOT_FOUND', 'Goods receipt not found'),
  BillNotFound: defineError('PURCHASING_BILL_NOT_FOUND', 'Vendor bill not found'),
  BillNotEditable: defineError(
    'PURCHASING_BILL_NOT_EDITABLE',
    'Only draft bills can be edited or recorded',
  ),
  DuplicateVendorInvoice: defineError(
    'PURCHASING_DUPLICATE_VENDOR_INVOICE',
    'A bill with this vendor invoice number is already recorded',
  ),
  ReceiptLineRequired: defineError(
    'PURCHASING_RECEIPT_LINE_REQUIRED',
    'Stock lines must be billed against a goods receipt line',
  ),
  OverBilled: defineError(
    'PURCHASING_OVER_BILLED',
    'You are billing more than was received and not yet billed',
  ),
  CategoryRequired: defineError(
    'PURCHASING_CATEGORY_REQUIRED',
    'Choose an expense category for expense lines',
  ),
  CategoryNotFound: defineError('PURCHASING_CATEGORY_NOT_FOUND', 'Expense category not found'),
  CategoryKeyTaken: defineError(
    'PURCHASING_CATEGORY_KEY_TAKEN',
    'An expense category with this key already exists',
  ),
  BillNotPayable: defineError(
    'PURCHASING_BILL_NOT_PAYABLE',
    'Only recorded bills with an outstanding amount can be paid',
  ),
  Overpayment: defineError(
    'PURCHASING_OVERPAYMENT',
    'The payment is more than the outstanding amount of the bill',
  ),
  VendorMismatch: defineError(
    'PURCHASING_VENDOR_MISMATCH',
    'The documents involved belong to different vendors',
  ),
  BillNotVoidable: defineError(
    'PURCHASING_BILL_NOT_VOIDABLE',
    'A bill with payments or debit notes cannot be voided',
  ),
  DebitNoteNotFound: defineError('PURCHASING_DEBIT_NOTE_NOT_FOUND', 'Debit note not found'),
  DebitQuantityExceeded: defineError(
    'PURCHASING_DEBIT_QUANTITY_EXCEEDED',
    'The debit note covers more quantity than is left on the bill line',
  ),
  DebitAmountExceeded: defineError(
    'PURCHASING_DEBIT_AMOUNT_EXCEEDED',
    'The debit note is more than is left on the bill line',
  ),
  DebitExceedsOutstanding: defineError(
    'PURCHASING_DEBIT_EXCEEDS_OUTSTANDING',
    'The debit note is more than the outstanding amount of the bill',
  ),
  ReturnNotStock: defineError(
    'PURCHASING_RETURN_NOT_STOCK',
    'Only stock lines received through a goods receipt can be returned',
  ),
  AccountNotFound: defineError(
    'PURCHASING_ACCOUNT_NOT_FOUND',
    'The bank or ledger account was not found in this organization',
  ),
  FileNotFound: defineError('PURCHASING_FILE_NOT_FOUND', 'The attached file was not found'),
  RecurringExpenseNotFound: defineError(
    'PURCHASING_RECURRING_NOT_FOUND',
    'Recurring expense not found',
  ),
  InvalidSchedule: defineError(
    'PURCHASING_INVALID_SCHEDULE',
    'The schedule must end on or after its first date',
  ),
} as const;

export type PurchasingErrorCode = (typeof PurchasingErrors)[keyof typeof PurchasingErrors]['code'];
