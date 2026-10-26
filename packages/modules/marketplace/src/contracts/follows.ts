import { z } from 'zod';
import { IsoDateTimeSchema, PageInputSchema, UuidSchema, pageSchema } from './common';
import { BusinessCardDtoSchema } from './directory';

export const FollowInputSchema = z.object({ organizationId: UuidSchema });
export type FollowInput = z.input<typeof FollowInputSchema>;

export const FollowStateDtoSchema = z.object({
  organizationId: UuidSchema,
  following: z.boolean(),
  /** `true` when this call changed something (a repeated follow or unfollow is a no-op). */
  changed: z.boolean(),
});
export type FollowStateDto = z.infer<typeof FollowStateDtoSchema>;

export const ListFollowingInputSchema = PageInputSchema;
export type ListFollowingInput = z.input<typeof ListFollowingInputSchema>;

export const FollowedBusinessDtoSchema = BusinessCardDtoSchema.extend({
  followedAt: IsoDateTimeSchema,
});
export type FollowedBusinessDto = z.infer<typeof FollowedBusinessDtoSchema>;

export const FollowingPageDtoSchema = pageSchema(FollowedBusinessDtoSchema);
export type FollowingPageDto = z.infer<typeof FollowingPageDtoSchema>;

export const FollowersFeedInputSchema = PageInputSchema;
export type FollowersFeedInput = z.input<typeof FollowersFeedInputSchema>;
