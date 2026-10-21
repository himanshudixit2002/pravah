import {
  type CustomerId,
  type OrganizationId,
  type Result,
  type UserId,
  err,
  ok,
} from '@pravah/kernel';
import { CustomerErrors } from './errors';
import { DEFAULT_COUNTRY, PINCODE_PATTERN, type AddressId } from './types';

export interface AddressProps {
  readonly id: AddressId;
  readonly customerId: CustomerId;
  readonly organizationId: OrganizationId;
  /** "Home", "Office", "Billing"... */
  readonly label: string | null;
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  /** Two-digit GST state code for India, null elsewhere. */
  readonly stateCode: string | null;
  readonly pincode: string | null;
  readonly country: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly isDefault: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly createdBy: UserId | null;
}

export interface AddressInput {
  readonly label?: string | null | undefined;
  readonly line1: string;
  readonly line2?: string | null | undefined;
  readonly city: string;
  readonly stateCode?: string | null | undefined;
  readonly pincode?: string | null | undefined;
  readonly country?: string | undefined;
  readonly latitude?: number | null | undefined;
  readonly longitude?: number | null | undefined;
  readonly isDefault?: boolean | undefined;
}

export interface CreateAddressInput extends AddressInput {
  readonly id: AddressId;
  readonly customerId: CustomerId;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId | null;
  readonly now: Date;
}

const LINE_MAX = 200;
const CITY_MAX = 100;

function clean(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed.length === 0 ? null : trimmed;
}

function invalid(field: string, reason: string) {
  return err(CustomerErrors.AddressInvalid({ field, reason }));
}

/** Validates a postal address. Indian addresses need a six-digit PIN and a two-digit state code. */
export function createAddress(input: CreateAddressInput): Result<AddressProps> {
  const line1 = clean(input.line1);
  if (line1 === null || line1.length > LINE_MAX) return invalid('line1', 'required');
  const line2 = clean(input.line2);
  if (line2 !== null && line2.length > LINE_MAX) return invalid('line2', 'too long');
  const city = clean(input.city);
  if (city === null || city.length > CITY_MAX) return invalid('city', 'required');
  const label = clean(input.label);
  if (label !== null && label.length > 40) return invalid('label', 'too long');
  const country = (input.country ?? DEFAULT_COUNTRY).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return invalid('country', 'ISO 3166-1 alpha-2 expected');
  const pincode = clean(input.pincode);
  const stateCode = clean(input.stateCode)?.toUpperCase() ?? null;
  if (country === DEFAULT_COUNTRY) {
    if (pincode !== null && !PINCODE_PATTERN.test(pincode)) return invalid('pincode', 'six digits');
    if (stateCode !== null && !/^[0-9]{2}$/.test(stateCode)) {
      return invalid('stateCode', 'two-digit GST state code');
    }
  } else if (pincode !== null && pincode.length > 20) {
    return invalid('pincode', 'too long');
  }
  const latitude = input.latitude ?? null;
  const longitude = input.longitude ?? null;
  if ((latitude === null) !== (longitude === null)) {
    return invalid('coordinates', 'latitude and longitude go together');
  }
  if (latitude !== null && (latitude < -90 || latitude > 90)) return invalid('latitude', 'range');
  if (longitude !== null && (longitude < -180 || longitude > 180)) {
    return invalid('longitude', 'range');
  }
  return ok({
    id: input.id,
    customerId: input.customerId,
    organizationId: input.organizationId,
    label,
    line1,
    line2,
    city,
    stateCode,
    pincode,
    country,
    latitude,
    longitude,
    isDefault: input.isDefault ?? false,
    createdAt: input.now,
    updatedAt: input.now,
    createdBy: input.actorId,
  });
}
