import { Phone, err, ok, type DomainError, type Result } from '@pravah/kernel';
import { OrderErrors } from './errors';
import { ORDER_LIMITS } from './types';

/** Six digits, not starting with 0 (India Post PIN codes). */
export const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;
/** GST state codes are two digits (`27` Maharashtra). */
export const STATE_CODE_PATTERN = /^[0-9]{2}$/;

/** Where a delivery goes; frozen onto the order (later profile edits never move a parcel). */
export interface DeliveryAddress {
  readonly name: string;
  /** E.164, normalised through the kernel `Phone`. */
  readonly phone: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly landmark: string | null;
  readonly city: string;
  readonly stateCode: string | null;
  readonly pincode: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
}

export interface DeliveryAddressInput {
  readonly name: string;
  readonly phone: string;
  readonly line1: string;
  readonly line2?: string | null | undefined;
  readonly landmark?: string | null | undefined;
  readonly city: string;
  readonly stateCode?: string | null | undefined;
  readonly pincode: string;
  readonly latitude?: number | null | undefined;
  readonly longitude?: number | null | undefined;
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length === 0 ? null : trimmed;
}

function invalid(field: string, reason: string): DomainError {
  return OrderErrors.AddressInvalid({ field, reason });
}

function required(field: string, value: string, max: number): Result<string, DomainError> {
  const text = clean(value);
  if (text === null) return err(invalid(field, 'required'));
  if (text.length > max) return err(invalid(field, `at most ${max} characters`));
  return ok(text);
}

function optional(
  field: string,
  value: string | null | undefined,
  max: number,
): Result<string | null, DomainError> {
  const text = clean(value);
  if (text !== null && text.length > max) return err(invalid(field, `at most ${max} characters`));
  return ok(text);
}

function coordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): Result<{ latitude: number | null; longitude: number | null }, DomainError> {
  const lat = latitude ?? null;
  const lng = longitude ?? null;
  if ((lat === null) !== (lng === null)) return err(invalid('latitude', 'give both coordinates'));
  if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) {
    return err(invalid('latitude', 'between -90 and 90'));
  }
  if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) {
    return err(invalid('longitude', 'between -180 and 180'));
  }
  return ok({ latitude: lat, longitude: lng });
}

/** Validates and normalises an address (trimmed text, E.164 phone, six-digit PIN code). */
export function createDeliveryAddress(
  input: DeliveryAddressInput,
): Result<DeliveryAddress, DomainError> {
  const name = required('name', input.name, ORDER_LIMITS.maxNameLength);
  if (!name.ok) return name;
  const phone = Phone.create(input.phone);
  if (!phone.ok) return err(invalid('phone', 'not a valid phone number'));
  const line1 = required('line1', input.line1, ORDER_LIMITS.maxAddressLineLength);
  if (!line1.ok) return line1;
  const line2 = optional('line2', input.line2, ORDER_LIMITS.maxAddressLineLength);
  if (!line2.ok) return line2;
  const landmark = optional('landmark', input.landmark, ORDER_LIMITS.maxLandmarkLength);
  if (!landmark.ok) return landmark;
  const city = required('city', input.city, ORDER_LIMITS.maxCityLength);
  if (!city.ok) return city;
  const stateCode = clean(input.stateCode);
  if (stateCode !== null && !STATE_CODE_PATTERN.test(stateCode)) {
    return err(invalid('stateCode', 'two-digit GST state code'));
  }
  const pincode = clean(input.pincode)?.replace(/\s/g, '') ?? '';
  if (!PINCODE_PATTERN.test(pincode)) return err(invalid('pincode', 'six-digit PIN code'));
  const point = coordinates(input.latitude, input.longitude);
  if (!point.ok) return point;
  return ok({
    name: name.value,
    phone: phone.value.e164,
    line1: line1.value,
    line2: line2.value,
    landmark: landmark.value,
    city: city.value,
    stateCode,
    pincode,
    ...point.value,
  });
}
