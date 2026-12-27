import { err, ok, type DomainError, type Result } from '@pravah/kernel';
import { SalesErrors } from './errors';

export interface AddressSnapshot {
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly stateCode: string | null;
  readonly pincode: string | null;
  readonly country: string;
}

/**
 * The buyer as printed on the document (name, phone, GSTIN, address), frozen at creation: a later
 * edit of the customer record never rewrites an issued invoice.
 */
export interface CustomerSnapshot {
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly gstin: string | null;
  readonly address: AddressSnapshot | null;
}

const STATE_CODE = /^\d{2}$/;

/**
 * Place of supply for GST: an explicit choice wins, then the state in the buyer's GSTIN (its first
 * two digits), then the billing address, then the supplier's own state (an over-the-counter sale
 * to an unregistered buyer is intra-state).
 */
export function resolvePlaceOfSupply(
  explicit: string | null,
  customer: CustomerSnapshot | null,
  supplierStateCode: string | null,
): Result<string, DomainError> {
  const candidates = [
    explicit,
    customer?.gstin?.slice(0, 2) ?? null,
    customer?.address?.stateCode ?? null,
    supplierStateCode,
  ];
  const found = candidates.find((c) => c !== null && STATE_CODE.test(c));
  return found === undefined || found === null ? err(SalesErrors.PlaceOfSupplyRequired()) : ok(found);
}

/** A walk-in buyer without a customer record. */
export const WALK_IN_CUSTOMER: CustomerSnapshot = {
  name: 'Walk-in customer',
  phone: null,
  email: null,
  gstin: null,
  address: null,
};
