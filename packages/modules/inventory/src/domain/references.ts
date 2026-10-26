import {
  ISSUE_REFERENCE_TYPES,
  RECEIPT_REFERENCE_TYPES,
  RESERVATION_REFERENCE_TYPES,
  RETURN_REFERENCE_TYPES,
  type IssueReferenceType,
  type MovementType,
  type ReceiptReferenceType,
  type ReservationReferenceType,
  type ReturnReferenceType,
  type StockReference,
} from './types';

const includes = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

export const isIssueReferenceType = (value: unknown): value is IssueReferenceType =>
  includes(ISSUE_REFERENCE_TYPES, value);
export const isReceiptReferenceType = (value: unknown): value is ReceiptReferenceType =>
  includes(RECEIPT_REFERENCE_TYPES, value);
export const isReturnReferenceType = (value: unknown): value is ReturnReferenceType =>
  includes(RETURN_REFERENCE_TYPES, value);
export const isReservationReferenceType = (value: unknown): value is ReservationReferenceType =>
  includes(RESERVATION_REFERENCE_TYPES, value);

/** The issue each kind of return reverses. */
export const RETURN_ORIGINAL: Readonly<Record<ReturnReferenceType, IssueReferenceType>> = {
  credit_note: 'invoice',
  invoice_void: 'invoice',
  order_return: 'order',
};

/** Invoices and storefront orders are sales; prizes are handed over (accounting expenses them). */
export function issueMovementType(type: IssueReferenceType): MovementType {
  return type === 'prize' ? 'prize' : 'sale';
}

export function receiptMovementType(type: ReceiptReferenceType): MovementType {
  return type === 'opening' ? 'opening' : 'purchase';
}

export function sameReference(
  a: StockReference<string> | null,
  b: StockReference<string> | null,
): boolean {
  return a !== null && b !== null && a.type === b.type && a.id === b.id;
}
