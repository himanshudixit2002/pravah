import { z } from 'zod';

/**
 * The `[orgSlug]` route segment every company-surface Server Action receives. The handler resolves
 * it with `orgActor(orgSlug)`, which 404s for anyone who is not an active member, so a forged slug
 * never reaches another tenant's data.
 */
export const OrgSlugSchema = z.string().trim().min(1).max(60);
