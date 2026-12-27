import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useErrorMessage, type UserFacingError } from '@/hooks/useErrorMessage';
import { errorCodeOf } from '@/lib/errors';

/**
 * Module error codes the customer flows explain in their own words (claims, orders, draws,
 * linking). Codes are the modules' stable ones; anything else falls back to the shell's map
 * (`src/lib/errors.ts`), which still shows the code.
 */
export const CUSTOMER_ERROR_KEYS = {
  CUSTOMER_SOURCE_UNAVAILABLE: 'sourceUnavailable',
  CUSTOMER_INVOICE_CODE_INVALID: 'invoiceCodeInvalid',
  CUSTOMER_DOWNLOAD_FAILED: 'downloadFailed',
  CLAIM_DUPLICATE: 'claimDuplicate',
  CLAIM_INVOICE_NOT_FOUND: 'claimInvoiceNotFound',
  CLAIM_INVOICE_VOID: 'claimInvoiceVoid',
  CLAIM_INVOICE_MISMATCH: 'claimInvoiceMismatch',
  CLAIM_QR_INVALID: 'claimQrInvalid',
  SALES_QR_INVALID: 'claimQrInvalid',
  SALES_QR_MISMATCH: 'claimInvoiceMismatch',
  CLAIM_CUSTOMER_NOT_LINKED: 'claimNotLinked',
  CLAIM_VELOCITY_EXCEEDED: 'claimTooMany',
  CLAIM_INVOICE_DATE_INVALID: 'claimDateInvalid',
  CAMPAIGN_INACTIVE: 'campaignInactive',
  PER_CUSTOMER_LIMIT: 'perCustomerLimit',
  PER_DAY_LIMIT: 'perDayLimit',
  VOUCHER_NOT_FOUND: 'voucherNotFound',
  EXPIRED: 'voucherExpired',
  ALREADY_REDEEMED: 'voucherRedeemed',
  VOUCHER_REVOKED: 'voucherRevoked',
  ORDER_NOT_FOUND: 'orderNotFound',
  ORDER_OUT_OF_STOCK: 'orderOutOfStock',
  ORDER_PRICE_CHANGED: 'orderPriceChanged',
  ORDER_SLOT_FULL: 'orderSlotFull',
  ORDER_SLOT_UNAVAILABLE: 'orderSlotUnavailable',
  ORDER_SLOT_REQUIRED: 'orderSlotRequired',
  ORDER_ADDRESS_REQUIRED: 'orderAddressRequired',
  ORDER_ADDRESS_INVALID: 'orderAddressInvalid',
  ORDER_BELOW_MINIMUM: 'orderBelowMinimum',
  ORDER_CANCEL_NOT_ALLOWED: 'orderCancelNotAllowed',
  ORDER_RETURN_WINDOW_CLOSED: 'orderReturnWindowClosed',
  ORDER_RETURN_NOT_ALLOWED: 'orderReturnNotAllowed',
  ORDER_RETURN_ALREADY_OPEN: 'orderReturnOpen',
  DRAW_NOT_FOUND: 'drawNotFound',
  WINNER_NOT_FOUND: 'winnerNotFound',
  INSTANT_WIN_PLAY_NOT_FOUND: 'playNotFound',
  INSTANT_WIN_INACTIVE: 'instantWinInactive',
  LOYALTY_INACTIVE: 'loyaltyInactive',
  REVIEW_OWN_VOTE: 'reviewOwnVote',
  REVIEW_REMOVED: 'reviewRemoved',
  LINK_NO_MATCH: 'linkNoMatch',
  LINK_OTP_INVALID: 'linkOtpInvalid',
  LINK_OTP_EXPIRED: 'linkOtpExpired',
  LINK_OTP_MAX_ATTEMPTS: 'linkOtpMaxAttempts',
  LINK_RATE_LIMITED: 'linkRateLimited',
  LINK_ALREADY_VERIFIED: 'linkAlreadyVerified',
  CUSTOMER_ALREADY_LINKED: 'linkAlreadyLinked',
} as const;

type CustomerErrorKey = (typeof CUSTOMER_ERROR_KEYS)[keyof typeof CUSTOMER_ERROR_KEYS];

function customerErrorKey(code: string): CustomerErrorKey | null {
  return Object.hasOwn(CUSTOMER_ERROR_KEYS, code)
    ? CUSTOMER_ERROR_KEYS[code as keyof typeof CUSTOMER_ERROR_KEYS]
    : null;
}

/** `useErrorMessage` that knows the customer flows' module codes first. */
export function useCustomerErrorMessage(): (error: unknown) => UserFacingError {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  return useCallback(
    (error: unknown) => {
      const code = errorCodeOf(error);
      const key = customerErrorKey(code);
      return key === null ? describe(error) : { message: t(`customer.errors.${key}`), code };
    },
    [describe, t],
  );
}
