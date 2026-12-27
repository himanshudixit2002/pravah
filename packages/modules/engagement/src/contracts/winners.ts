import { z } from 'zod';
import { WINNER_STATUSES } from '../domain/winner';
import { IsoDateTimeSchema, PageInputSchema, UuidSchema } from './common';
import { FulfilmentMethodSchema } from './prizes';

export const WinnerStatusSchema = z.enum(WINNER_STATUSES);

export const DeliveryAddressSchema = z.object({
  line1: z.string().min(1).max(200),
  line2: z.string().max(200).nullable(),
  city: z.string().min(1).max(100),
  stateCode: z.string().max(2).nullable(),
  pincode: z.string().regex(/^[1-9][0-9]{5}$/),
  phone: z.string().max(20).nullable(),
});

export const PrizeClaimDetailsSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('delivery'), address: DeliveryAddressSchema }),
  z.object({
    method: z.literal('pickup'),
    pickupAt: IsoDateTimeSchema,
    branchId: UuidSchema.nullable(),
  }),
]);

export const ClaimPrizeInputSchema = z.object({
  winnerId: UuidSchema,
  claim: PrizeClaimDetailsSchema,
});
export type ClaimPrizeInput = z.input<typeof ClaimPrizeInputSchema>;

export const VerifyWinnerInputSchema = z.discriminatedUnion('decision', [
  z.object({ winnerId: UuidSchema, decision: z.literal('verify') }),
  z.object({
    winnerId: UuidSchema,
    decision: z.literal('disqualify'),
    reason: z.string().min(3).max(500),
  }),
]);
export type VerifyWinnerInput = z.input<typeof VerifyWinnerInputSchema>;

export const StartFulfilmentInputSchema = z.object({
  winnerId: UuidSchema,
  carrier: z.string().max(80).nullable().optional(),
  trackingRef: z.string().max(120).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});
export type StartFulfilmentInput = z.input<typeof StartFulfilmentInputSchema>;

export const WinnerIdInputSchema = z.object({ winnerId: UuidSchema });
export type WinnerIdInput = z.input<typeof WinnerIdInputSchema>;

export const OptInWinnerPhotoInputSchema = z.object({
  winnerId: UuidSchema,
  optIn: z.boolean(),
  photoFileId: UuidSchema.nullable().optional(),
  testimonial: z.string().max(500).nullable().optional(),
});
export type OptInWinnerPhotoInput = z.input<typeof OptInWinnerPhotoInputSchema>;

export const ListWinnersInputSchema = PageInputSchema.extend({
  drawId: UuidSchema.optional(),
  status: WinnerStatusSchema.optional(),
});
export type ListWinnersInput = z.input<typeof ListWinnersInputSchema>;

export const ForfeitExpiredInputSchema = z.object({
  limit: z.number().int().min(1).max(1000).optional(),
});
export type ForfeitExpiredInput = z.input<typeof ForfeitExpiredInputSchema>;

export const GetWinnersWallInputSchema = PageInputSchema.extend({
  campaignId: UuidSchema.nullable().optional(),
  organizationId: UuidSchema.nullable().optional(),
});
export type GetWinnersWallInput = z.input<typeof GetWinnersWallInputSchema>;

export const WinnerDtoSchema = z.object({
  id: UuidSchema,
  organizationId: UuidSchema,
  drawId: UuidSchema.nullable(),
  playId: UuidSchema.nullable(),
  customerId: UuidSchema,
  prizeId: UuidSchema,
  tierNo: z.number().int().nullable(),
  status: WinnerStatusSchema,
  announcedAt: IsoDateTimeSchema,
  claimDeadline: IsoDateTimeSchema,
  verifiedAt: IsoDateTimeSchema.nullable(),
  claimMethod: FulfilmentMethodSchema.nullable(),
  claimedAt: IsoDateTimeSchema.nullable(),
  deliveredAt: IsoDateTimeSchema.nullable(),
  forfeitedAt: IsoDateTimeSchema.nullable(),
  forfeitReason: z.string().nullable(),
  photoOptIn: z.boolean(),
  version: z.number().int(),
});
export type WinnerDto = z.infer<typeof WinnerDtoSchema>;

/** One line of the public wall: masked identity only, photo and testimonial only when opted in. */
export const WallEntryDtoSchema = z.object({
  winnerId: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  campaignId: UuidSchema.nullable(),
  drawId: UuidSchema.nullable(),
  drawName: z.string().nullable(),
  prizeName: z.string(),
  tierNo: z.number().int().nullable(),
  maskedName: z.string(),
  maskedPhone: z.string().nullable(),
  announcedAt: IsoDateTimeSchema,
  photoFileId: UuidSchema.nullable(),
  testimonial: z.string().nullable(),
});
export type WallEntryDto = z.infer<typeof WallEntryDtoSchema>;

export const MyWinningDtoSchema = z.object({
  winnerId: UuidSchema,
  organizationId: UuidSchema,
  organizationName: z.string(),
  drawId: UuidSchema.nullable(),
  drawName: z.string().nullable(),
  prizeId: UuidSchema,
  prizeName: z.string(),
  fulfilmentMethods: z.array(FulfilmentMethodSchema),
  status: WinnerStatusSchema,
  claimDeadline: IsoDateTimeSchema,
  announcedAt: IsoDateTimeSchema,
  photoOptIn: z.boolean(),
});
export type MyWinningDto = z.infer<typeof MyWinningDtoSchema>;

export const ForfeitReportDtoSchema = z.object({
  forfeited: z.number().int(),
  promoted: z.number().int(),
  returnedToStock: z.number().int(),
});
export type ForfeitReportDto = z.infer<typeof ForfeitReportDtoSchema>;
