import { z } from 'zod';
import {
  COST_SOURCES,
  FULFILMENT_METHODS,
  PRIZE_MAX_IMAGES,
  PRIZE_MAX_STOCK,
} from '../domain/prize';
import { IsoDateTimeSchema, NonNegativeMoneySchema, PageInputSchema, UuidSchema } from './common';

export const CostSourceSchema = z.enum(COST_SOURCES);
export const FulfilmentMethodSchema = z.enum(FULFILMENT_METHODS);

const PrizeFieldsSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).nullable().optional(),
  imageFileIds: z.array(UuidSchema).max(PRIZE_MAX_IMAGES).optional(),
  value: NonNegativeMoneySchema,
  costSource: CostSourceSchema,
  productId: UuidSchema.nullable().optional(),
  fulfilmentMethods: z.array(FulfilmentMethodSchema).min(1).max(2),
  claimWindowDays: z.number().int().min(1).max(365).optional(),
});

export const CreatePrizeInputSchema = PrizeFieldsSchema.extend({
  stock: z.number().int().min(0).max(PRIZE_MAX_STOCK),
});
export type CreatePrizeInput = z.input<typeof CreatePrizeInputSchema>;

export const UpdatePrizeInputSchema = PrizeFieldsSchema.partial().extend({
  prizeId: UuidSchema,
  expectedVersion: z.number().int().positive(),
  isActive: z.boolean().optional(),
});
export type UpdatePrizeInput = z.input<typeof UpdatePrizeInputSchema>;

export const AdjustPrizeStockInputSchema = z.object({
  prizeId: UuidSchema,
  delta: z
    .number()
    .int()
    .min(-PRIZE_MAX_STOCK)
    .max(PRIZE_MAX_STOCK)
    .refine((n) => n !== 0, 'a non-zero change'),
  reason: z.string().min(3).max(200),
});
export type AdjustPrizeStockInput = z.input<typeof AdjustPrizeStockInputSchema>;

export const ListPrizesInputSchema = PageInputSchema.extend({
  includeInactive: z.boolean().optional(),
});
export type ListPrizesInput = z.input<typeof ListPrizesInputSchema>;

export const PrizeDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  name: z.string(),
  description: z.string().nullable(),
  imageFileIds: z.array(UuidSchema),
  value: NonNegativeMoneySchema,
  costSource: CostSourceSchema,
  productId: UuidSchema.nullable(),
  fulfilmentMethods: z.array(FulfilmentMethodSchema),
  claimWindowDays: z.number().int(),
  stock: z.number().int(),
  isActive: z.boolean(),
  version: z.number().int(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type PrizeDto = z.infer<typeof PrizeDtoSchema>;
