import { z } from 'zod';
import { GST_TREATMENTS, PURCHASING_LIMITS } from '../domain/types';
import {
  ExpectedVersionSchema,
  IsoDateTimeSchema,
  NotesSchema,
  UuidSchema,
  pageInputShape,
  pageSchema,
} from './common';

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const VendorAddressInputSchema = z.object({
  line1: optionalText(200),
  line2: optionalText(200),
  city: optionalText(200),
  state: optionalText(200),
  pincode: optionalText(6),
  country: z.string().trim().length(2).optional(),
});

/** The full account number may come in; only its masked form is ever stored or returned. */
export const VendorBankInputSchema = z.object({
  accountHolder: optionalText(120),
  bankName: optionalText(120),
  accountNumber: optionalText(40),
  ifsc: optionalText(11),
  upiId: optionalText(320),
});

const vendorFields = {
  legalName: optionalText(PURCHASING_LIMITS.maxNameLength),
  gstTreatment: z.enum(GST_TREATMENTS).optional(),
  gstin: optionalText(15),
  pan: optionalText(10),
  stateCode: optionalText(2),
  email: optionalText(200),
  phone: optionalText(20),
  contactPerson: optionalText(120),
  address: VendorAddressInputSchema.optional(),
  paymentTermsDays: z.number().int().min(0).max(PURCHASING_LIMITS.maxPaymentTermsDays).optional(),
  bank: VendorBankInputSchema.nullable().optional(),
  notes: NotesSchema.nullable().optional(),
};

export const CreateVendorInputSchema = z.object({
  name: z.string().trim().min(2).max(PURCHASING_LIMITS.maxNameLength),
  ...vendorFields,
});
export type CreateVendorInput = z.input<typeof CreateVendorInputSchema>;

export const UpdateVendorInputSchema = z.object({
  vendorId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
  name: z.string().trim().min(2).max(PURCHASING_LIMITS.maxNameLength).optional(),
  ...vendorFields,
});
export type UpdateVendorInput = z.input<typeof UpdateVendorInputSchema>;

export const ArchiveVendorInputSchema = z.object({
  vendorId: UuidSchema,
  expectedVersion: ExpectedVersionSchema,
});
export type ArchiveVendorInput = z.input<typeof ArchiveVendorInputSchema>;

export const GetVendorInputSchema = z.object({ vendorId: UuidSchema });
export type GetVendorInput = z.input<typeof GetVendorInputSchema>;

export const ListVendorsInputSchema = z.object({
  search: z.string().trim().max(100).nullable().optional(),
  includeArchived: z.boolean().optional(),
  ...pageInputShape,
});
export type ListVendorsInput = z.input<typeof ListVendorsInputSchema>;

export const VendorDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  legalName: z.string().nullable(),
  gstTreatment: z.enum(GST_TREATMENTS),
  gstin: z.string().nullable(),
  pan: z.string().nullable(),
  stateCode: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  contactPerson: z.string().nullable(),
  address: z.object({
    line1: z.string().nullable(),
    line2: z.string().nullable(),
    city: z.string().nullable(),
    state: z.string().nullable(),
    pincode: z.string().nullable(),
    country: z.string(),
  }),
  paymentTermsDays: z.number().int(),
  bank: z
    .object({
      accountHolder: z.string().nullable(),
      bankName: z.string().nullable(),
      accountNumberMasked: z.string().nullable(),
      ifsc: z.string().nullable(),
      upiId: z.string().nullable(),
    })
    .nullable(),
  notes: z.string().nullable(),
  archivedAt: IsoDateTimeSchema.nullable(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type VendorDto = z.infer<typeof VendorDtoSchema>;

export const VendorPageDtoSchema = pageSchema(VendorDtoSchema);
export type VendorPageDto = z.infer<typeof VendorPageDtoSchema>;
