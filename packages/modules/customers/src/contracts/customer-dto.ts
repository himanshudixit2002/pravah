import { z } from 'zod';
import {
  ConsentSchema,
  CustomerSourceSchema,
  CustomerStatusSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  MoneyJsonSchema,
  UuidSchema,
} from './schemas';

export const CustomerDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  displayName: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  gstin: z.string().nullable(),
  isB2b: z.boolean(),
  birthday: IsoDateSchema.nullable(),
  tags: z.array(z.string()),
  notes: z.string().nullable(),
  consent: ConsentSchema,
  /** Set once the customer verified this contact on the platform. */
  userId: UuidSchema.nullable(),
  linked: z.boolean(),
  linkedAt: IsoDateTimeSchema.nullable(),
  mergedIntoId: UuidSchema.nullable(),
  source: CustomerSourceSchema,
  status: CustomerStatusSchema,
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  deletedAt: IsoDateTimeSchema.nullable(),
});
export type CustomerDto = z.infer<typeof CustomerDtoSchema>;

export const AddressDtoSchema = z.object({
  id: UuidSchema,
  customerId: UuidSchema,
  label: z.string().nullable(),
  line1: z.string(),
  line2: z.string().nullable(),
  city: z.string(),
  stateCode: z.string().nullable(),
  pincode: z.string().nullable(),
  country: z.string().length(2),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  isDefault: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type AddressDto = z.infer<typeof AddressDtoSchema>;

export const CustomerStatsDtoSchema = z.object({
  visitCount: z.number().int().nonnegative(),
  lifetimeSpend: MoneyJsonSchema,
  outstanding: MoneyJsonSchema,
  firstPurchaseAt: IsoDateTimeSchema.nullable(),
  lastPurchaseAt: IsoDateTimeSchema.nullable(),
  updatedAt: IsoDateTimeSchema,
});
export type CustomerStatsDto = z.infer<typeof CustomerStatsDtoSchema>;

export const SegmentRefDtoSchema = z.object({ id: UuidSchema, key: z.string(), name: z.string() });
export type SegmentRefDto = z.infer<typeof SegmentRefDtoSchema>;

/** Profile, addresses, purchase stats and current segment memberships in one read. */
export const Customer360DtoSchema = z.object({
  customer: CustomerDtoSchema,
  addresses: z.array(AddressDtoSchema),
  stats: CustomerStatsDtoSchema,
  segments: z.array(SegmentRefDtoSchema),
});
export type Customer360Dto = z.infer<typeof Customer360DtoSchema>;

export const CustomerListItemDtoSchema = CustomerDtoSchema.extend({
  stats: CustomerStatsDtoSchema.nullable(),
});
export type CustomerListItemDto = z.infer<typeof CustomerListItemDtoSchema>;

export const CustomerPageDtoSchema = z.object({
  items: z.array(CustomerListItemDtoSchema),
  nextCursor: z.string().nullable(),
});
export type CustomerPageDto = z.infer<typeof CustomerPageDtoSchema>;

export const DuplicateGroupDtoSchema = z.object({
  reason: z.literal('similar_name'),
  score: z.number().min(0).max(1),
  customers: z.array(CustomerDtoSchema).min(2),
});
export type DuplicateGroupDto = z.infer<typeof DuplicateGroupDtoSchema>;

export const CustomerFactsDtoSchema = z.object({
  organizationId: UuidSchema,
  customerId: UuidSchema,
  visitCount: z.number().int().nonnegative(),
  lifetimeSpend: MoneyJsonSchema,
  outstanding: MoneyJsonSchema,
  firstPurchaseAt: IsoDateTimeSchema.nullable(),
  lastPurchaseAt: IsoDateTimeSchema.nullable(),
  segmentIds: z.array(UuidSchema),
  segmentKeys: z.array(z.string()),
  tags: z.array(z.string()),
  isB2b: z.boolean(),
  birthday: IsoDateSchema.nullable(),
  linkedUserId: UuidSchema.nullable(),
});
export type CustomerFactsDto = z.infer<typeof CustomerFactsDtoSchema>;
