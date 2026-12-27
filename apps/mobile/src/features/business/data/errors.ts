import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { type UserFacingError, useErrorMessage } from '@/hooks/useErrorMessage';
import { errorCodeOf } from '@/lib/errors';
import type enIN from '@/locales/en-IN.json';

/** Keys under `business.errors.*`: messages for the codes business screens meet. */
export type BusinessErrorKey = keyof (typeof enIN)['business']['errors'];

/**
 * Error code -> `business.errors.*` key for codes the shell's map (`src/lib/errors.ts`) does not
 * word: the counter's own checks, inventory and customers refusals, and rewards' code reasons.
 * Anything else falls back to the shell's message, so every failure still shows its code.
 */
export const BUSINESS_ERROR_KEYS: Readonly<Record<string, BusinessErrorKey>> = {
  BUSINESS_NOT_CONNECTED: 'notConnected',
  BUSINESS_CART_EMPTY: 'cartEmpty',
  BUSINESS_CART_TOO_MANY_LINES: 'cartTooManyLines',
  BUSINESS_CART_QUANTITY_INVALID: 'quantityInvalid',
  BUSINESS_CART_PRICE_INVALID: 'priceInvalid',
  BUSINESS_CART_DISCOUNT_INVALID: 'discountInvalid',
  BUSINESS_CART_DISCOUNT_TOO_LARGE: 'discountTooLarge',
  BUSINESS_CART_DISCOUNTS_EXCEED_BILL: 'discountsExceedBill',
  BUSINESS_CART_VOUCHER_EXCEEDS_BILL: 'voucherExceedsBill',
  BUSINESS_TENDER_INVALID: 'tenderInvalid',
  BUSINESS_TENDER_TOO_MANY: 'tenderTooMany',
  BUSINESS_TENDER_CASH_SHORT: 'cashShort',
  BUSINESS_TENDER_EXCEEDS_BILL: 'paymentsExceedBill',
  BUSINESS_TENDER_CREDIT_NEEDS_CUSTOMER: 'creditNeedsCustomer',
  INSUFFICIENT_STOCK: 'insufficientStock',
  INVENTORY_REASON_REQUIRED: 'reasonRequired',
  INVENTORY_INVALID_QUANTITY: 'quantityInvalid',
  INVENTORY_NOT_TRACKED: 'notTracked',
  INVENTORY_LOCATION_NOT_FOUND: 'locationNotFound',
  INVENTORY_VARIANT_NOT_FOUND: 'productNotFound',
  CATALOG_PRODUCT_NOT_FOUND: 'productNotFound',
  CATALOG_VARIANT_NOT_FOUND: 'productNotFound',
  CUSTOMER_NOT_FOUND: 'customerNotFound',
  CUSTOMER_DUPLICATE: 'customerDuplicate',
  CUSTOMER_NOT_ACTIVE: 'customerNotActive',
  CODE_NOT_FOUND: 'codeNotFound',
  EXPIRED: 'codeExpired',
  ALREADY_REDEEMED: 'codeAlreadyRedeemed',
  NOT_FOR_CUSTOMER: 'codeNotForCustomer',
  CAMPAIGN_INACTIVE: 'codeCampaignInactive',
  MIN_SPEND_NOT_MET: 'codeMinSpend',
  BRANCH_NOT_ELIGIBLE: 'codeBranchNotEligible',
  STACKING_NOT_ALLOWED: 'codeStacking',
  DAILY_LIMIT_REACHED: 'codeDailyLimit',
};

export function businessErrorKey(error: unknown): BusinessErrorKey | null {
  return BUSINESS_ERROR_KEYS[errorCodeOf(error)] ?? null;
}

/** `useErrorMessage` with business wording first; the shell's map answers everything else. */
export function useBusinessErrorMessage(): (error: unknown) => UserFacingError {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  return useCallback(
    (error: unknown) => {
      const key = businessErrorKey(error);
      return key === null
        ? describe(error)
        : { message: t(`business.errors.${key}`), code: errorCodeOf(error) };
    },
    [describe, t],
  );
}
