import {
  CommonErrors,
  err,
  ok,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { buildBankDetails, type VendorBankDetails, type VendorBankInput } from './bank-details';
import { addDaysToInstant } from './dates';
import { PurchasingErrors } from './errors';
import { isGstStateCode, normalizeGstin, normalizePan } from './gstin';
import { PURCHASING_LIMITS, type GstTreatment, type VendorId } from './types';

export interface VendorAddress {
  readonly line1: string | null;
  readonly line2: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly pincode: string | null;
  readonly country: string;
}

export interface VendorProps {
  readonly id: VendorId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly legalName: string | null;
  readonly gstTreatment: GstTreatment;
  readonly gstin: string | null;
  readonly pan: string | null;
  /** GST state of the vendor's registration (from the GSTIN) or address; drives CGST/SGST vs IGST. */
  readonly stateCode: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly contactPerson: string | null;
  readonly address: VendorAddress;
  readonly paymentTermsDays: number;
  readonly bank: VendorBankDetails | null;
  readonly notes: string | null;
  readonly archivedAt: Date | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Address fields to change; omitted (or undefined) fields keep their value. */
export type VendorAddressPatch = {
  readonly [K in keyof VendorAddress]?: VendorAddress[K] | undefined;
};

/** Everything an editor may set; omitted fields keep their value on update. */
export interface VendorFields {
  readonly name?: string | undefined;
  readonly legalName?: string | null | undefined;
  readonly gstTreatment?: GstTreatment | undefined;
  readonly gstin?: string | null | undefined;
  readonly pan?: string | null | undefined;
  readonly stateCode?: string | null | undefined;
  readonly email?: string | null | undefined;
  readonly phone?: string | null | undefined;
  readonly contactPerson?: string | null | undefined;
  readonly address?: VendorAddressPatch | undefined;
  readonly paymentTermsDays?: number | undefined;
  readonly bank?: VendorBankInput | null | undefined;
  readonly notes?: string | null | undefined;
}

const EMPTY_ADDRESS: VendorAddress = {
  line1: null,
  line2: null,
  city: null,
  state: null,
  pincode: null,
  country: 'IN',
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 -]{6,18}$/;
const PINCODE = /^[1-9][0-9]{5}$/;

const invalid = (field: string, reason: string) =>
  err(CommonErrors.ValidationFailed({ field, reason }));

function optionalText(value: string | null, field: string, max: number): Result<string | null> {
  if (value === null) return ok(null);
  const trimmed = value.trim();
  if (trimmed.length === 0) return ok(null);
  return trimmed.length > max ? invalid(field, `at most ${max} characters`) : ok(trimmed);
}

function buildAddress(base: VendorAddress, patch: VendorAddressPatch): Result<VendorAddress> {
  const merged: VendorAddress = {
    line1: patch.line1 === undefined ? base.line1 : patch.line1,
    line2: patch.line2 === undefined ? base.line2 : patch.line2,
    city: patch.city === undefined ? base.city : patch.city,
    state: patch.state === undefined ? base.state : patch.state,
    pincode: patch.pincode === undefined ? base.pincode : patch.pincode,
    country: patch.country ?? base.country,
  };
  const fields = ['line1', 'line2', 'city', 'state'] as const;
  const out: Record<string, string | null> = {};
  for (const field of fields) {
    const value = optionalText(merged[field], `address.${field}`, 200);
    if (!value.ok) return value;
    out[field] = value.value;
  }
  const pincode = optionalText(merged.pincode, 'address.pincode', 6);
  if (!pincode.ok) return pincode;
  if (pincode.value !== null && !PINCODE.test(pincode.value))
    return invalid('address.pincode', 'six digits');
  const country = merged.country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return invalid('address.country', 'ISO 3166 alpha-2');
  return ok({
    line1: out.line1 ?? null,
    line2: out.line2 ?? null,
    city: out.city ?? null,
    state: out.state ?? null,
    pincode: pincode.value,
    country,
  });
}

/**
 * Tax identity rules: a registered vendor needs a valid GSTIN and its state code follows the GSTIN;
 * other vendors may name a state (for reverse-charge purchases) but never carry a GSTIN. The PAN of
 * a registered vendor is part of its GSTIN.
 */
function taxIdentity(
  treatment: GstTreatment,
  gstinRaw: string | null,
  panRaw: string | null,
  stateRaw: string | null,
): Result<{ gstin: string | null; pan: string | null; stateCode: string | null }, DomainError> {
  const pan = panRaw === null || panRaw.trim() === '' ? null : normalizePan(panRaw);
  if (panRaw !== null && panRaw.trim() !== '' && pan === null) return invalid('pan', 'invalid PAN');
  if (treatment === 'registered') {
    const gstin = gstinRaw === null ? null : normalizeGstin(gstinRaw);
    if (gstin === null) return err(PurchasingErrors.InvalidGstin({ gstin: gstinRaw }));
    return ok({ gstin, pan: gstin.slice(2, 12), stateCode: gstin.slice(0, 2) });
  }
  if (gstinRaw !== null && gstinRaw.trim() !== '') {
    return err(PurchasingErrors.InvalidGstin({ reason: 'only registered vendors have a GSTIN' }));
  }
  const stateCode = stateRaw === null || stateRaw.trim() === '' ? null : stateRaw.trim();
  if (stateCode !== null && !isGstStateCode(stateCode))
    return invalid('stateCode', 'unknown GST state code');
  return ok({ gstin: null, pan, stateCode: treatment === 'overseas' ? null : stateCode });
}

function contact(value: string | null, field: 'email' | 'phone'): Result<string | null> {
  const text = optionalText(value, field, 200);
  if (!text.ok || text.value === null) return text;
  const pattern = field === 'email' ? EMAIL : PHONE;
  return pattern.test(text.value) ? ok(text.value) : invalid(field, `invalid ${field}`);
}

/** Applies fields over a base (a new vendor's defaults or the stored vendor) and validates all. */
function applyFields(base: VendorProps, fields: VendorFields): Result<VendorProps, DomainError> {
  const name = (fields.name ?? base.name).trim();
  if (name.length < 2 || name.length > PURCHASING_LIMITS.maxNameLength)
    return invalid('name', `2 to ${PURCHASING_LIMITS.maxNameLength} characters`);
  const legalName = optionalText(
    fields.legalName === undefined ? base.legalName : fields.legalName,
    'legalName',
    PURCHASING_LIMITS.maxNameLength,
  );
  if (!legalName.ok) return legalName;
  const treatment = fields.gstTreatment ?? base.gstTreatment;
  const identity = taxIdentity(
    treatment,
    fields.gstin === undefined ? base.gstin : fields.gstin,
    fields.pan === undefined ? base.pan : fields.pan,
    fields.stateCode === undefined ? base.stateCode : fields.stateCode,
  );
  if (!identity.ok) return identity;
  const email = contact(fields.email === undefined ? base.email : fields.email, 'email');
  if (!email.ok) return email;
  const phone = contact(fields.phone === undefined ? base.phone : fields.phone, 'phone');
  if (!phone.ok) return phone;
  const person = optionalText(
    fields.contactPerson === undefined ? base.contactPerson : fields.contactPerson,
    'contactPerson',
    120,
  );
  if (!person.ok) return person;
  const address = buildAddress(base.address, fields.address ?? {});
  if (!address.ok) return address;
  const terms = fields.paymentTermsDays ?? base.paymentTermsDays;
  if (!Number.isInteger(terms) || terms < 0 || terms > PURCHASING_LIMITS.maxPaymentTermsDays)
    return invalid('paymentTermsDays', `0 to ${PURCHASING_LIMITS.maxPaymentTermsDays} days`);
  const bank = fields.bank === undefined ? ok(base.bank) : buildBankDetails(fields.bank);
  if (!bank.ok) return bank;
  const notes = optionalText(
    fields.notes === undefined ? base.notes : fields.notes,
    'notes',
    PURCHASING_LIMITS.maxNotesLength,
  );
  if (!notes.ok) return notes;
  return ok({
    ...base,
    name,
    legalName: legalName.value,
    gstTreatment: treatment,
    ...identity.value,
    email: email.value,
    phone: phone.value,
    contactPerson: person.value,
    address: address.value,
    paymentTermsDays: terms,
    bank: bank.value,
    notes: notes.value,
  });
}

export interface NewVendor {
  readonly id: VendorId;
  readonly organizationId: OrganizationId;
  readonly fields: VendorFields & { readonly name: string };
  readonly now: Date;
}

export function createVendor(input: NewVendor): Result<VendorProps, DomainError> {
  return applyFields(
    {
      id: input.id,
      organizationId: input.organizationId,
      name: input.fields.name,
      legalName: null,
      gstTreatment: 'unregistered',
      gstin: null,
      pan: null,
      stateCode: null,
      email: null,
      phone: null,
      contactPerson: null,
      address: EMPTY_ADDRESS,
      paymentTermsDays: 0,
      bank: null,
      notes: null,
      archivedAt: null,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    },
    input.fields,
  );
}

/** Edits an active vendor; the repository bumps the version under optimistic concurrency. */
export function updateVendor(
  vendor: VendorProps,
  fields: VendorFields,
  now: Date,
): Result<VendorProps, DomainError> {
  if (vendor.archivedAt !== null)
    return err(PurchasingErrors.VendorArchived({ vendorId: vendor.id }));
  const next = applyFields(vendor, fields);
  return next.ok ? ok({ ...next.value, updatedAt: now }) : next;
}

/** Soft delete: history keeps pointing at the vendor, new documents cannot. Idempotent. */
export function archiveVendor(vendor: VendorProps, now: Date): VendorProps {
  return vendor.archivedAt === null ? { ...vendor, archivedAt: now, updatedAt: now } : vendor;
}

/** New documents need a live vendor. */
export function requireActiveVendor(
  vendor: VendorProps | null,
  vendorId: string,
): Result<VendorProps> {
  if (vendor === null) return err(PurchasingErrors.VendorNotFound({ vendorId }));
  if (vendor.archivedAt !== null) return err(PurchasingErrors.VendorArchived({ vendorId }));
  return ok(vendor);
}

/** Bill date plus the vendor's payment terms (0 days: due on the bill date). */
export function dueDateFor(vendor: Pick<VendorProps, 'paymentTermsDays'>, billDate: Date): Date {
  return addDaysToInstant(billDate, vendor.paymentTermsDays);
}

/** Only registered vendors put GST on their bills; the others issue a bill of supply. */
export function chargesGst(vendor: Pick<VendorProps, 'gstTreatment'>): boolean {
  return vendor.gstTreatment === 'registered';
}
