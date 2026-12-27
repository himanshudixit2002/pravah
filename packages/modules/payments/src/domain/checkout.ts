import { type Money } from '@pravah/kernel';
import { type GatewayProvider } from './constants';
import { type GatewayNotes } from './notes';

export interface CheckoutPrefill {
  readonly name: string | null;
  readonly email: string | null;
  readonly contact: string | null;
}

/** What the payer sees in the checkout sheet; chosen server-side, never by the client. */
export interface CheckoutDisplay {
  readonly name: string;
  readonly description: string;
  readonly prefill: CheckoutPrefill;
  readonly themeColor: string;
}

/**
 * Everything Razorpay Checkout (web) and the native SDK (mobile) need to open a payment sheet. It
 * carries the public key id only: secrets never leave the server.
 */
export interface CheckoutDescriptor {
  readonly provider: GatewayProvider;
  readonly keyId: string;
  readonly orderId: string;
  readonly amount: Money;
  readonly name: string;
  readonly description: string;
  readonly prefill: CheckoutPrefill;
  readonly notes: GatewayNotes;
  readonly themeColor: string;
}

export const EMPTY_PREFILL: CheckoutPrefill = { name: null, email: null, contact: null };

export const DEFAULT_THEME_COLOR = '#4F46E5';
export const THEME_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export function buildCheckoutDescriptor(input: {
  readonly provider: GatewayProvider;
  readonly keyId: string;
  readonly orderId: string;
  readonly amount: Money;
  readonly display: CheckoutDisplay;
  readonly notes: GatewayNotes;
}): CheckoutDescriptor {
  const { display } = input;
  return {
    provider: input.provider,
    keyId: input.keyId,
    orderId: input.orderId,
    amount: input.amount,
    name: display.name,
    description: display.description,
    prefill: display.prefill,
    notes: input.notes,
    themeColor: THEME_COLOR_PATTERN.test(display.themeColor)
      ? display.themeColor
      : DEFAULT_THEME_COLOR,
  };
}
