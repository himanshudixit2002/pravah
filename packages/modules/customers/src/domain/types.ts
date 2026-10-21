import { type Id } from '@pravah/kernel';

export type SegmentId = Id<'SegmentId'>;
export type AddressId = Id<'AddressId'>;
export type LinkVerificationId = Id<'LinkVerificationId'>;
export type InvoiceId = Id<'InvoiceId'>;

export const CUSTOMER_STATUSES = ['active', 'merged', 'deleted'] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

/** Mirrors the `source` enum of the `CustomerCreated` event. */
export const CUSTOMER_SOURCES = ['manual', 'pos', 'import', 'storefront', 'claim', 'link'] as const;
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number];

export const CONTACT_TYPES = ['phone', 'email'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

/** Mirrors the `via` enum of the `CustomerLinked` event. */
export const LINK_VIAS = ['phone_otp', 'email_otp', 'invoice_qr'] as const;
export type LinkVia = (typeof LINK_VIAS)[number];

export interface Consent {
  readonly marketing: boolean;
  readonly whatsapp: boolean;
}

/** A partial consent update; `undefined` keys keep the current value. */
export interface ConsentPatch {
  readonly marketing?: boolean | undefined;
  readonly whatsapp?: boolean | undefined;
}

export const DEFAULT_CONSENT: Consent = { marketing: false, whatsapp: false };

/** Same pattern as `organizations.gstin` in the foundation migration. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
/** Indian PIN codes: six digits, never starting with 0. */
export const PINCODE_PATTERN = /^[1-9][0-9]{5}$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const DISPLAY_NAME_MAX_LENGTH = 120;
export const TAG_MAX_LENGTH = 40;
export const MAX_TAGS = 20;
export const NOTES_MAX_LENGTH = 5000;
export const NOTE_MAX_LENGTH = 1000;
export const DEFAULT_COUNTRY = 'IN';
export const DEFAULT_CURRENCY = 'INR';
