/** A postal address as typed (prize delivery, storefront delivery). */
export interface AddressDraft {
  readonly name: string;
  readonly phone: string;
  readonly line1: string;
  readonly line2: string;
  readonly city: string;
  readonly pincode: string;
}

export type AddressField = keyof AddressDraft;
export type AddressErrors = Partial<Record<AddressField, 'required' | 'invalid'>>;

export const EMPTY_ADDRESS: AddressDraft = {
  name: '',
  phone: '',
  line1: '',
  line2: '',
  city: '',
  pincode: '',
};

/** The cleaned address: E.164 phone, trimmed lines, `line2` null when blank. */
export interface ValidAddress {
  readonly name: string;
  readonly phone: string;
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly pincode: string;
}

const PINCODE = /^[1-9][0-9]{5}$/;
const MOBILE = /^[6-9][0-9]{9}$/;

/**
 * Indian address checks: a 10-digit mobile number (with or without +91 or the trunk 0) and a
 * 6-digit PIN code that does not start with 0.
 */
export function validateAddress(
  draft: AddressDraft,
):
  | { readonly ok: true; readonly value: ValidAddress }
  | { readonly ok: false; readonly errors: AddressErrors } {
  const errors: AddressErrors = {};
  const name = draft.name.trim();
  const phone = draft.phone
    .replace(/\D/g, '')
    .replace(/^91(?=\d{10}$)/, '')
    .replace(/^0(?=\d{10}$)/, '');
  const line1 = draft.line1.trim();
  const city = draft.city.trim();
  const pincode = draft.pincode.trim();
  if (name === '') errors.name = 'required';
  if (phone === '') errors.phone = 'required';
  else if (!MOBILE.test(phone)) errors.phone = 'invalid';
  if (line1 === '') errors.line1 = 'required';
  if (city === '') errors.city = 'required';
  if (pincode === '') errors.pincode = 'required';
  else if (!PINCODE.test(pincode)) errors.pincode = 'invalid';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const line2 = draft.line2.trim();
  return {
    ok: true,
    value: { name, phone: `+91${phone}`, line1, line2: line2 === '' ? null : line2, city, pincode },
  };
}
