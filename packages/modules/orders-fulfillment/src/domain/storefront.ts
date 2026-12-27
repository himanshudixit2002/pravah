import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { OrderErrors } from './errors';
import { type DeliveryCharges } from './pricing';
import { type ServiceArea, type ServiceRadius } from './service-area';
import { type FulfilmentChoice, type PaymentMode } from './types';

/** The storefront ordering modes (SPEC: enquiry only, pay at the store or on delivery, pay online). */
export const ORDERING_MODES = ['enquiry', 'pay_at_store_or_delivery', 'pay_online'] as const;
export type OrderingMode = (typeof ORDERING_MODES)[number];

/**
 * What checkout needs to know about a business's storefront: whether it takes orders, how the
 * customer pays, pickup and delivery options, charges and where it delivers. Read from the
 * marketplace storefront settings through `StorefrontOrderingSource`.
 */
export interface StorefrontOrdering {
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly acceptingOrders: boolean;
  readonly orderingMode: OrderingMode;
  readonly pickup: boolean;
  readonly homeDelivery: boolean;
  readonly charges: DeliveryCharges;
  readonly serviceAreas: readonly ServiceArea[];
  /** Centre for the radius rule (the default branch's location); radius km comes from settings. */
  readonly location: { readonly latitude: number; readonly longitude: number } | null;
  readonly timezone: string;
  readonly currency: string;
}

/** The payment modes an ordering mode allows for pickup and for delivery. */
export function allowedPaymentModes(
  mode: OrderingMode,
  choice: FulfilmentChoice,
): readonly PaymentMode[] {
  switch (mode) {
    case 'enquiry':
      return ['enquiry'];
    case 'pay_at_store_or_delivery':
      return choice === 'pickup' ? ['pay_at_store'] : ['pay_on_delivery'];
    case 'pay_online':
      return ['pay_online'];
  }
}

/** Checkout rules: the storefront takes orders, offers the chosen fulfilment and payment mode. */
export function checkCheckout(
  storefront: StorefrontOrdering,
  choice: FulfilmentChoice,
  paymentMode: PaymentMode,
): Result<void, DomainError> {
  if (!storefront.acceptingOrders) return err(OrderErrors.StorefrontClosed());
  if (choice === 'pickup' && !storefront.pickup) {
    return err(OrderErrors.FulfilmentNotAllowed({ choice }));
  }
  if (choice === 'delivery' && !storefront.homeDelivery) {
    return err(OrderErrors.FulfilmentNotAllowed({ choice }));
  }
  const allowed = allowedPaymentModes(storefront.orderingMode, choice);
  if (!allowed.includes(paymentMode)) {
    return err(OrderErrors.PaymentModeNotAllowed({ paymentMode, allowed: [...allowed] }));
  }
  return ok();
}

export function radiusFrom(
  storefront: StorefrontOrdering,
  km: number | null,
): ServiceRadius | null {
  if (km === null || storefront.location === null) return null;
  return { ...storefront.location, km };
}
