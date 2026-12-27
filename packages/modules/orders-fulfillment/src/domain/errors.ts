import { defineError } from '@pravah/kernel';

/**
 * Stable error codes of the orders context. SQL functions raise `'<CODE>: message'` and the
 * Supabase adapters map the leading code back to these factories, so one list serves both sides.
 */
export const OrderErrors = {
  OrderNotFound: defineError('ORDER_NOT_FOUND', 'Order not found'),
  ReturnNotFound: defineError('ORDER_RETURN_NOT_FOUND', 'Return request not found'),
  StorefrontClosed: defineError(
    'ORDER_STOREFRONT_CLOSED',
    'This business is not taking orders right now',
  ),
  PaymentModeNotAllowed: defineError(
    'ORDER_PAYMENT_MODE_NOT_ALLOWED',
    'This business does not accept that way of paying',
  ),
  FulfilmentNotAllowed: defineError(
    'ORDER_FULFILMENT_NOT_ALLOWED',
    'This business does not offer that kind of delivery',
  ),
  AddressRequired: defineError('ORDER_ADDRESS_REQUIRED', 'Add a delivery address'),
  AddressInvalid: defineError('ORDER_ADDRESS_INVALID', 'The delivery address is incomplete'),
  OutsideServiceArea: defineError(
    'ORDER_OUTSIDE_SERVICE_AREA',
    'This business does not deliver to that address',
  ),
  SlotRequired: defineError('ORDER_SLOT_REQUIRED', 'Choose a delivery slot'),
  SlotUnavailable: defineError('ORDER_SLOT_UNAVAILABLE', 'That delivery slot is not available'),
  SlotFull: defineError('ORDER_SLOT_FULL', 'That delivery slot is full; choose another one'),
  EmptyCart: defineError('ORDER_EMPTY', 'Add at least one item'),
  TooManyLines: defineError('ORDER_TOO_MANY_LINES', 'An order can hold at most 100 lines'),
  InvalidQuantity: defineError('ORDER_INVALID_QUANTITY', 'Quantities must be positive'),
  DuplicateLine: defineError('ORDER_DUPLICATE_LINE', 'Each item can appear only once'),
  ProductUnavailable: defineError(
    'ORDER_PRODUCT_UNAVAILABLE',
    'Some items are no longer available',
  ),
  PriceChanged: defineError(
    'ORDER_PRICE_CHANGED',
    'Some prices changed since you added the items; review your cart',
  ),
  OutOfStock: defineError('ORDER_OUT_OF_STOCK', 'Some items are out of stock'),
  CurrencyMismatch: defineError('ORDER_CURRENCY_MISMATCH', 'Items must share one currency'),
  BelowMinimum: defineError('ORDER_BELOW_MINIMUM', 'The order is below the minimum amount'),
  AwaitingPayment: defineError(
    'ORDER_AWAITING_PAYMENT',
    'This order is confirmed automatically once the online payment arrives',
  ),
  CancelNotAllowed: defineError(
    'ORDER_CANCEL_NOT_ALLOWED',
    'This order can no longer be cancelled',
  ),
  WrongFulfilment: defineError(
    'ORDER_WRONG_FULFILMENT',
    'That step does not apply to how this order is fulfilled',
  ),
  CourierDetailsRequired: defineError(
    'ORDER_COURIER_DETAILS_REQUIRED',
    'Enter the courier name and tracking number',
  ),
  AssigneeRequired: defineError(
    'ORDER_ASSIGNEE_REQUIRED',
    'Choose the team member who delivers this order',
  ),
  AssigneeNotMember: defineError(
    'ORDER_ASSIGNEE_NOT_MEMBER',
    'The delivery person must be an active team member',
  ),
  ProofRequired: defineError(
    'ORDER_PROOF_REQUIRED',
    'Capture a delivery photo or the customer’s OTP first',
  ),
  ProofNotAllowed: defineError(
    'ORDER_PROOF_NOT_ALLOWED',
    'Proof of delivery can be captured only while the order is with the delivery person',
  ),
  ProofAlreadyCaptured: defineError(
    'ORDER_PROOF_ALREADY_CAPTURED',
    'Proof of delivery was already captured',
  ),
  OtpNotIssued: defineError('ORDER_OTP_NOT_ISSUED', 'No delivery OTP was sent for this order'),
  OtpInvalid: defineError('ORDER_OTP_INVALID', 'The OTP is not correct'),
  OtpExpired: defineError('ORDER_OTP_EXPIRED', 'The OTP expired; send a new one'),
  OtpLocked: defineError('ORDER_OTP_LOCKED', 'Too many wrong OTPs; send a new one'),
  ReturnNotAllowed: defineError(
    'ORDER_RETURN_NOT_ALLOWED',
    'Only delivered orders can be returned',
  ),
  ReturnWindowClosed: defineError(
    'ORDER_RETURN_WINDOW_CLOSED',
    'The return window for this order has closed',
  ),
  ReturnAlreadyOpen: defineError(
    'ORDER_RETURN_ALREADY_OPEN',
    'A return request for this order is already open',
  ),
  ReturnLinesInvalid: defineError(
    'ORDER_RETURN_LINES_INVALID',
    'Choose items and quantities from this order',
  ),
  AlreadyPaid: defineError('ORDER_ALREADY_PAID', 'This order was already paid'),
  NotPaid: defineError('ORDER_NOT_PAID', 'Nothing was paid for this order'),
  InvoiceMismatch: defineError(
    'ORDER_INVOICE_MISMATCH',
    'This order is already linked to another invoice',
  ),
  SettingsInvalid: defineError('ORDER_SETTINGS_INVALID', 'Some order settings are invalid'),
  BranchNotFound: defineError('ORDER_BRANCH_NOT_FOUND', 'That branch does not take orders'),
} as const;

export type OrderErrorCode = (typeof OrderErrors)[keyof typeof OrderErrors]['code'];
