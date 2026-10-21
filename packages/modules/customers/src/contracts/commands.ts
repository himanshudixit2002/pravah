import { z } from 'zod';
import { DISPLAY_NAME_MAX_LENGTH, NOTE_MAX_LENGTH, NOTES_MAX_LENGTH } from '../domain/types';
import {
  ConsentPatchSchema,
  CustomerSourceSchema,
  PageInputSchema,
  TagsSchema,
  UuidSchema,
} from './schemas';

const ProfileFieldsSchema = z.object({
  displayName: z.string().trim().min(1).max(DISPLAY_NAME_MAX_LENGTH),
  phone: z.string().max(32).nullable().optional(),
  email: z.string().max(254).nullable().optional(),
  gstin: z.string().max(15).nullable().optional(),
  isB2b: z.boolean().optional(),
  birthday: z.string().max(10).nullable().optional(),
  tags: TagsSchema.optional(),
  notes: z.string().max(NOTES_MAX_LENGTH).nullable().optional(),
  consent: ConsentPatchSchema.optional(),
});

export const CreateCustomerInputSchema = ProfileFieldsSchema.extend({
  source: CustomerSourceSchema.default('manual'),
  /** POS wants the existing row back; the dashboard form wants to be told. */
  onDuplicate: z.enum(['fail', 'return_existing']).default('fail'),
});
export type CreateCustomerInput = z.input<typeof CreateCustomerInputSchema>;
export type CreateCustomerCommand = z.output<typeof CreateCustomerInputSchema>;

export const UpdateCustomerInputSchema = ProfileFieldsSchema.partial().extend({
  customerId: UuidSchema,
  /** The version the client loaded; a mismatch is `CONFLICT`. */
  version: z.number().int().positive(),
});
export type UpdateCustomerInput = z.infer<typeof UpdateCustomerInputSchema>;

export const DeleteCustomerInputSchema = z.object({
  customerId: UuidSchema,
  version: z.number().int().positive(),
});
export type DeleteCustomerInput = z.infer<typeof DeleteCustomerInputSchema>;

export const AddAddressInputSchema = z.object({
  customerId: UuidSchema,
  label: z.string().max(40).nullable().optional(),
  line1: z.string().min(1).max(200),
  line2: z.string().max(200).nullable().optional(),
  city: z.string().min(1).max(100),
  stateCode: z.string().max(2).nullable().optional(),
  pincode: z.string().max(20).nullable().optional(),
  country: z.string().length(2).optional(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  isDefault: z.boolean().optional(),
});
export type AddAddressInput = z.infer<typeof AddAddressInputSchema>;

export const TagCustomerInputSchema = z.object({
  customerId: UuidSchema,
  add: TagsSchema.optional(),
  remove: TagsSchema.optional(),
});
export type TagCustomerInput = z.infer<typeof TagCustomerInputSchema>;

export const AddNoteInputSchema = z.object({
  customerId: UuidSchema,
  note: z.string().trim().min(1).max(NOTE_MAX_LENGTH),
});
export type AddNoteInput = z.infer<typeof AddNoteInputSchema>;

export const MergeCustomersInputSchema = z.object({
  survivorId: UuidSchema,
  loserIds: z.array(UuidSchema).min(1).max(20),
});
export type MergeCustomersInput = z.infer<typeof MergeCustomersInputSchema>;

export const CustomerFiltersSchema = z.object({
  search: z.string().trim().max(100).optional(),
  tags: TagsSchema.optional(),
  isB2b: z.boolean().optional(),
  linked: z.boolean().optional(),
});

export const ListCustomersInputSchema = CustomerFiltersSchema.extend({
  includeInactive: z.boolean().optional(),
}).extend(PageInputSchema.shape);
export type ListCustomersInput = z.infer<typeof ListCustomersInputSchema>;

export const GetCustomer360InputSchema = z.object({ customerId: UuidSchema });
export type GetCustomer360Input = z.infer<typeof GetCustomer360InputSchema>;

export const FindDuplicatesInputSchema = z.object({
  limit: z.number().int().min(1).max(200).optional(),
});
export type FindDuplicatesInput = z.infer<typeof FindDuplicatesInputSchema>;
