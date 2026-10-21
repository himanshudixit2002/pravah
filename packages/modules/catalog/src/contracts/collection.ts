import { z } from 'zod';
import {
  COLLECTION_DESCRIPTION_MAX_LENGTH,
  COLLECTION_NAME_MAX_LENGTH,
} from '../domain/collection';
import { CATALOG_LIMITS } from '../domain/types';
import { ExpectedVersionSchema, IsoDateTimeSchema, SlugSchema } from './schemas';

const CollectionNameSchema = z.string().trim().min(1).max(COLLECTION_NAME_MAX_LENGTH);
const CollectionDescriptionSchema = z.string().max(COLLECTION_DESCRIPTION_MAX_LENGTH).nullable();
const ProductIdsSchema = z.array(z.uuid()).max(CATALOG_LIMITS.maxCollectionItems);

export const CreateCollectionInputSchema = z.object({
  name: CollectionNameSchema,
  slug: SlugSchema.optional(),
  description: CollectionDescriptionSchema.default(null),
  visibleFrom: IsoDateTimeSchema.nullable().default(null),
  visibleUntil: IsoDateTimeSchema.nullable().default(null),
  sortOrder: z.number().int().default(0),
  isFeatured: z.boolean().default(false),
  coverFileId: z.uuid().nullable().default(null),
  productIds: ProductIdsSchema.default([]),
});
export type CreateCollectionInput = z.input<typeof CreateCollectionInputSchema>;

export const UpdateCollectionInputSchema = z.object({
  collectionId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  name: CollectionNameSchema.optional(),
  slug: SlugSchema.optional(),
  description: CollectionDescriptionSchema.optional(),
  sortOrder: z.number().int().optional(),
  isFeatured: z.boolean().optional(),
  coverFileId: z.uuid().nullable().optional(),
  /** Replaces the ordered product list when present. */
  productIds: ProductIdsSchema.optional(),
});
export type UpdateCollectionInput = z.input<typeof UpdateCollectionInputSchema>;

export const ScheduleCollectionInputSchema = z.object({
  collectionId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
  visibleFrom: IsoDateTimeSchema.nullable(),
  visibleUntil: IsoDateTimeSchema.nullable(),
});
export type ScheduleCollectionInput = z.input<typeof ScheduleCollectionInputSchema>;

export const DeleteCollectionInputSchema = z.object({
  collectionId: z.uuid(),
  expectedVersion: ExpectedVersionSchema,
});
export type DeleteCollectionInput = z.input<typeof DeleteCollectionInputSchema>;

export const CollectionDtoSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  visibleFrom: IsoDateTimeSchema.nullable(),
  visibleUntil: IsoDateTimeSchema.nullable(),
  /** Whether the window contains the moment the DTO was built. */
  isVisible: z.boolean(),
  sortOrder: z.number().int(),
  isFeatured: z.boolean(),
  coverFileId: z.uuid().nullable(),
  productIds: z.array(z.uuid()),
  version: z.number().int().positive(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  deletedAt: IsoDateTimeSchema.nullable(),
});
export type CollectionDto = z.infer<typeof CollectionDtoSchema>;
