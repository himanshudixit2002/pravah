'use server';

import { type AsyncResult } from '@pravah/kernel';
import {
  BranchRefInputSchema,
  CreateBranchInputSchema,
  UpdateBranchInputSchema,
  type BranchDto,
} from '@pravah/organizations';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { defineAction, type ActionContext } from '@/server/action';
import { cacheTags, expireTags } from '@/server/cache-tags';
import { OrgSlugSchema } from '../shared/org-slug';

/**
 * Branch actions (`organization.manage`; creating or reactivating also checks the plan's
 * `locations` limit). Branches show on the public storefront, so a change expires its cache.
 */
async function scope(orgSlug: string, context: ActionContext) {
  const [actor, { organizations }] = await Promise.all([
    context.orgActor(orgSlug),
    context.container(),
  ]);
  return { actor, useCases: organizations.useCases };
}

async function saved(
  write: AsyncResult<BranchDto>,
  organization: { readonly id: string; readonly slug: string },
): AsyncResult<BranchDto> {
  const result = await write;
  if (result.ok) {
    expireTags(cacheTags.org(organization.id), cacheTags.storefront(organization.slug));
    refresh();
  }
  return result;
}

export const createBranch = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: CreateBranchInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<BranchDto> => {
    const { actor, useCases } = await scope(orgSlug, context);
    return saved(useCases.createBranch.execute(input, actor.ctx), actor.organization);
  },
  { name: 'company.createBranch' },
);

export const updateBranch = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: UpdateBranchInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<BranchDto> => {
    const { actor, useCases } = await scope(orgSlug, context);
    return saved(useCases.updateBranch.execute(input, actor.ctx), actor.organization);
  },
  { name: 'company.updateBranch' },
);

export const setBranchActive = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: BranchRefInputSchema, active: z.boolean() }),
  async ({ orgSlug, input, active }, context): AsyncResult<BranchDto> => {
    const { actor, useCases } = await scope(orgSlug, context);
    const useCase = active ? useCases.reactivateBranch : useCases.deactivateBranch;
    return saved(useCase.execute(input, actor.ctx), actor.organization);
  },
  { name: 'company.setBranchActive' },
);
