import { z } from 'zod';

/**
 * The organization slug every dashboard action carries. Actions resolve the actor from it
 * (`orgActor(orgSlug)`), which answers 404 to anyone who is not an active member.
 */
export const OrgSlugSchema = z.string().trim().min(1).max(60);

/** `{ orgSlug }`, spread into an action's input schema with `.extend(OrgScope.shape)`. */
export const OrgScope = z.object({ orgSlug: OrgSlugSchema });
