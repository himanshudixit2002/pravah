import { defineError } from '@pravah/kernel';

/**
 * Problems the counter catches before anything reaches the server. They follow the sales module's
 * rules (a flat discount above its base is refused, never clamped; payments never exceed the bill;
 * an unpaid remainder needs a named customer) so the cashier hears the same thing from either side.
 * `business.errors.*` translates every code.
 */
export const CartErrors = {
  Empty: defineError('BUSINESS_CART_EMPTY', 'Add an item to the bill'),
  TooManyLines: defineError('BUSINESS_CART_TOO_MANY_LINES', 'A bill holds at most 200 lines'),
  QuantityInvalid: defineError(
    'BUSINESS_CART_QUANTITY_INVALID',
    'Enter a quantity above zero with at most three decimals',
  ),
  PriceInvalid: defineError('BUSINESS_CART_PRICE_INVALID', 'Enter a price of zero or more'),
  DiscountInvalid: defineError(
    'BUSINESS_CART_DISCOUNT_INVALID',
    'A percentage discount is between 0 and 100',
  ),
  DiscountTooLarge: defineError(
    'BUSINESS_CART_DISCOUNT_TOO_LARGE',
    'The discount is more than the amount it applies to',
  ),
  DiscountsExceedBill: defineError(
    'BUSINESS_CART_DISCOUNTS_EXCEED_BILL',
    'Discounts and codes are worth more than the bill',
  ),
  VoucherExceedsBill: defineError(
    'BUSINESS_CART_VOUCHER_EXCEEDS_BILL',
    'Vouchers taken as payment are worth more than the bill',
  ),
  TenderInvalid: defineError('BUSINESS_TENDER_INVALID', 'Every payment needs an amount above zero'),
  TooManyTenders: defineError('BUSINESS_TENDER_TOO_MANY', 'Split a bill into at most 10 payments'),
  CashShort: defineError(
    'BUSINESS_TENDER_CASH_SHORT',
    'Cash received is less than the cash amount',
  ),
  PaymentsExceedBill: defineError(
    'BUSINESS_TENDER_EXCEEDS_BILL',
    'Payments add up to more than the bill',
  ),
  CreditNeedsCustomer: defineError(
    'BUSINESS_TENDER_CREDIT_NEEDS_CUSTOMER',
    'Add the customer before leaving part of the bill unpaid',
  ),
} as const;
