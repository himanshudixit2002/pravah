import { err, ok, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { DEFAULT_SLOT_SETTINGS, validateSlotSettings, type SlotSettings } from './delivery-slot';
import { OrderErrors } from './errors';
import { DELIVERY_METHODS, ORDER_LIMITS, type DeliveryMethod } from './types';

/**
 * The order policy this module owns (`order_settings`, ADR-0076). Where and for how much a business
 * delivers comes from its storefront (marketplace); how it fulfils comes from here.
 */
export interface OrderSettings {
  readonly organizationId: OrganizationId;
  /** Days after delivery a customer may ask for a return; 0 turns returns off. Copied onto orders. */
  readonly returnWindowDays: number;
  /** What "delivery" at checkout becomes until the business ships by courier or sends staff. */
  readonly defaultDeliveryMethod: DeliveryMethod;
  /** Own-staff deliveries need a photo or the customer's OTP before they count as delivered. */
  readonly requireDeliveryProof: boolean;
  /** Send the customer a delivery OTP when own staff head out. */
  readonly deliveryOtp: boolean;
  readonly otpTtlMinutes: number;
  /** Deliver within this many km of the fulfilling branch (on top of the storefront's list). */
  readonly deliveryRadiusKm: number | null;
  /** Online-payment orders still unpaid after this long are cancelled by the job; null keeps them. */
  readonly autoCancelUnpaidMinutes: number | null;
  readonly slots: SlotSettings;
  /** 0 until the first save; optimistic concurrency token afterwards. */
  readonly version: number;
}

export type OrderSettingsPatch = Partial<Omit<OrderSettings, 'organizationId' | 'version'>>;

export function defaultOrderSettings(organizationId: OrganizationId): OrderSettings {
  return {
    organizationId,
    returnWindowDays: 7,
    defaultDeliveryMethod: 'own_delivery',
    requireDeliveryProof: false,
    deliveryOtp: true,
    otpTtlMinutes: ORDER_LIMITS.defaultOtpTtlMinutes,
    deliveryRadiusKm: null,
    autoCancelUnpaidMinutes: null,
    slots: DEFAULT_SLOT_SETTINGS,
    version: 0,
  };
}

function invalid(field: string, reason: string): DomainError {
  return OrderErrors.SettingsInvalid({ field, reason });
}

function integerIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Applies a patch and validates the whole result (the SQL function checks the same ranges). */
export function applySettingsPatch(
  current: OrderSettings,
  patch: OrderSettingsPatch,
): Result<OrderSettings, DomainError> {
  const next: OrderSettings = { ...current, ...patch };
  if (!integerIn(next.returnWindowDays, 0, ORDER_LIMITS.maxReturnWindowDays)) {
    return err(invalid('returnWindowDays', 'between 0 and 90 days'));
  }
  if (!DELIVERY_METHODS.includes(next.defaultDeliveryMethod)) {
    return err(invalid('defaultDeliveryMethod', 'own_delivery or courier'));
  }
  if (!integerIn(next.otpTtlMinutes, 5, 10_080)) {
    return err(invalid('otpTtlMinutes', 'between 5 minutes and 7 days'));
  }
  if (
    next.deliveryRadiusKm !== null &&
    !integerIn(next.deliveryRadiusKm, 1, ORDER_LIMITS.maxRadiusKm)
  ) {
    return err(invalid('deliveryRadiusKm', 'between 1 and 100 km'));
  }
  if (
    next.autoCancelUnpaidMinutes !== null &&
    !integerIn(next.autoCancelUnpaidMinutes, 5, ORDER_LIMITS.maxUnpaidMinutes)
  ) {
    return err(invalid('autoCancelUnpaidMinutes', 'between 5 minutes and 7 days'));
  }
  const slots = validateSlotSettings(next.slots);
  if (!slots.ok) return slots;
  return ok({ ...next, slots: slots.value });
}
