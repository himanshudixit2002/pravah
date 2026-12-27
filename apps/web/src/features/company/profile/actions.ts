'use server';

import { type AsyncResult } from '@pravah/kernel';
import {
  RequestVerificationInputSchema,
  UpdateProfileInputSchema,
  type OrganizationDto,
  type VerificationRequestDto,
} from '@pravah/organizations';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { OrgSlugSchema } from '../shared/org-slug';

/**
 * Company profile actions (`organization.manage`, checked by the use cases and RLS). The profile
 * feeds the public storefront header, so a save also expires its cached copy.
 */
export const updateProfile = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: UpdateProfileInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<OrganizationDto> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const saved = await organizations.useCases.updateProfile.execute(input, actor.ctx);
    if (saved.ok) {
      expireTags(cacheTags.org(saved.value.id), cacheTags.storefront(saved.value.slug));
      refresh();
    }
    return saved;
  },
  { name: 'company.updateProfile' },
);

/** Submits uploaded documents for the verified badge; platform admins decide. */
export const requestVerification = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: RequestVerificationInputSchema }),
  async ({ orgSlug, input }, { orgActor, container }): AsyncResult<VerificationRequestDto> => {
    const [actor, { organizations }] = await Promise.all([orgActor(orgSlug), container()]);
    const requested = await organizations.useCases.requestVerification.execute(input, actor.ctx);
    if (requested.ok) refresh();
    return requested;
  },
  { name: 'company.requestVerification' },
);
