import {
  CreateCustomerInputSchema,
  GSTIN_PATTERN,
  MAX_TAGS,
  NOTES_MAX_LENGTH,
  TAG_MAX_LENGTH,
  type CreateCustomerInput,
  type CustomerDto,
  type UpdateCustomerInput,
} from '@pravah/customers';
import { z } from 'zod';

/**
 * The customer form: the module's `CreateCustomerInput` fields (its contract supplies the name
 * rules), with text inputs that hold '' for "empty" so they stay controlled. Validation messages
 * are keys (`GSTIN_INVALID`, `FIELD_REQUIRED`) translated by the form.
 */
const shape = CreateCustomerInputSchema.shape;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;

export const CustomerFormSchema = z.object({
  displayName: shape.displayName,
  phone: z
    .string()
    .trim()
    .max(32)
    .refine((value) => value === '' || PHONE.test(value), 'PHONE_INVALID'),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => value === '' || EMAIL.test(value), 'EMAIL_INVALID'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => value === '' || GSTIN_PATTERN.test(value), 'GSTIN_INVALID'),
  isB2b: z.boolean(),
  birthday: z
    .string()
    .trim()
    .refine((value) => value === '' || ISO_DATE.test(value), 'FIELD_INVALID'),
  tags: z.array(z.string().trim().max(TAG_MAX_LENGTH)).max(MAX_TAGS),
  notes: z.string().max(NOTES_MAX_LENGTH),
  marketing: z.boolean(),
  whatsapp: z.boolean(),
});

export type CustomerFormValues = z.input<typeof CustomerFormSchema>;
export type CustomerFormOutput = z.output<typeof CustomerFormSchema>;

export const CUSTOMER_FORM_FIELDS = [
  'displayName',
  'phone',
  'email',
  'gstin',
  'isB2b',
  'birthday',
  'tags',
  'notes',
  'marketing',
  'whatsapp',
] as const satisfies readonly (keyof CustomerFormValues)[];

const blankToNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export function emptyCustomerForm(initialName = ''): CustomerFormValues {
  return {
    displayName: initialName,
    phone: '',
    email: '',
    gstin: '',
    isB2b: false,
    birthday: '',
    tags: [],
    notes: '',
    marketing: false,
    whatsapp: false,
  };
}

export function customerFormFromDto(customer: CustomerDto): CustomerFormValues {
  return {
    displayName: customer.displayName,
    phone: customer.phone ?? '',
    email: customer.email ?? '',
    gstin: customer.gstin ?? '',
    isB2b: customer.isB2b,
    birthday: customer.birthday ?? '',
    tags: [...customer.tags],
    notes: '',
    marketing: customer.consent.marketing,
    whatsapp: customer.consent.whatsapp,
  };
}

/** A GSTIN implies a business customer (the module enforces the same rule). */
function profileOf(values: CustomerFormOutput) {
  const gstin = blankToNull(values.gstin);
  return {
    displayName: values.displayName.trim(),
    phone: blankToNull(values.phone),
    email: blankToNull(values.email),
    gstin,
    isB2b: values.isB2b || gstin !== null,
    birthday: blankToNull(values.birthday),
    tags: values.tags,
    consent: { marketing: values.marketing, whatsapp: values.whatsapp },
  };
}

export function toCreateCustomerInput(
  values: CustomerFormOutput,
  source: 'manual' | 'pos' = 'manual',
): CreateCustomerInput {
  return {
    ...profileOf(values),
    notes: blankToNull(values.notes),
    source,
    onDuplicate: source === 'pos' ? 'return_existing' : 'fail',
  };
}

/** Only what changed, so a concurrent edit to another field is not overwritten. */
export function toUpdateCustomerInput(
  customer: CustomerDto,
  values: CustomerFormOutput,
): UpdateCustomerInput {
  const next = profileOf(values);
  const sameTags =
    next.tags.length === customer.tags.length &&
    next.tags.every((tag, index) => tag.toLowerCase() === customer.tags[index]);
  return {
    customerId: customer.id,
    version: customer.version,
    ...(next.displayName !== customer.displayName ? { displayName: next.displayName } : {}),
    ...(next.phone !== customer.phone ? { phone: next.phone } : {}),
    ...(next.email !== customer.email ? { email: next.email } : {}),
    ...(next.gstin !== customer.gstin ? { gstin: next.gstin } : {}),
    ...(next.isB2b !== customer.isB2b ? { isB2b: next.isB2b } : {}),
    ...(next.birthday !== customer.birthday ? { birthday: next.birthday } : {}),
    ...(sameTags ? {} : { tags: next.tags }),
    ...(next.consent.marketing !== customer.consent.marketing ||
    next.consent.whatsapp !== customer.consent.whatsapp
      ? { consent: next.consent }
      : {}),
  };
}
