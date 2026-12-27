'use server';

import { ok, type AsyncResult } from '@pravah/kernel';
import {
  ChangeMemberRoleInputSchema,
  CreateCustomRoleInputSchema,
  DeleteCustomRoleInputSchema,
  InviteMemberInputSchema,
  MemberRefInputSchema,
  RemoveMemberInputSchema,
  RevokeInviteInputSchema,
  SetMemberBranchesInputSchema,
  UpdateCustomRoleInputSchema,
  type InviteDto,
  type MemberDto,
  type RoleDto,
} from '@pravah/organizations';
import { refresh } from 'next/cache';
import { z } from 'zod';
import { OrgSlugSchema } from '@/features/company/shared/org-slug';
import { defineAction, type ActionContext } from '@/server/action';

/**
 * Team and role actions. The organizations use cases check `team.manage`, the staff limit, the
 * owner rules (only owners assign the owner role; the last owner stays) and the grant-subset rule
 * for custom roles; the SQL functions and guard triggers check them again.
 */

async function scope(orgSlug: string, context: ActionContext) {
  const [actor, { organizations }] = await Promise.all([
    context.orgActor(orgSlug),
    context.container(),
  ]);
  return { ctx: actor.ctx, useCases: organizations.useCases };
}

/** Refreshes the page after a successful write so lists and counts re-render on the server. */
async function andRefresh<T>(write: AsyncResult<T>): AsyncResult<T> {
  const result = await write;
  if (result.ok) refresh();
  return result;
}

export const inviteMember = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: InviteMemberInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<InviteDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.inviteMember.execute(input, ctx));
  },
  { name: 'team.invite' },
);

export const revokeInvite = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: RevokeInviteInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<InviteDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.revokeInvite.execute(input, ctx));
  },
  { name: 'team.revokeInvite' },
);

export const changeMemberRole = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: ChangeMemberRoleInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<MemberDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.changeMemberRole.execute(input, ctx));
  },
  { name: 'team.changeRole' },
);

export const setMemberBranches = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: SetMemberBranchesInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<MemberDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.setMemberBranches.execute(input, ctx));
  },
  { name: 'team.setBranches' },
);

export const setMemberSuspended = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: MemberRefInputSchema, suspended: z.boolean() }),
  async ({ orgSlug, input, suspended }, context): AsyncResult<MemberDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    const useCase = suspended ? useCases.suspendMember : useCases.reactivateMember;
    return andRefresh(useCase.execute(input, ctx));
  },
  { name: 'team.setSuspended' },
);

export const removeMember = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: RemoveMemberInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<{ readonly removed: true }> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    const removed = await andRefresh(useCases.removeMember.execute(input, ctx));
    return removed.ok ? ok({ removed: true }) : removed;
  },
  { name: 'team.remove' },
);

export const createCustomRole = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: CreateCustomRoleInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<RoleDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.createCustomRole.execute(input, ctx));
  },
  { name: 'team.createRole' },
);

export const updateCustomRole = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: UpdateCustomRoleInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<RoleDto> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    return andRefresh(useCases.updateCustomRole.execute(input, ctx));
  },
  { name: 'team.updateRole' },
);

export const deleteCustomRole = defineAction(
  z.object({ orgSlug: OrgSlugSchema, input: DeleteCustomRoleInputSchema }),
  async ({ orgSlug, input }, context): AsyncResult<{ readonly deleted: true }> => {
    const { ctx, useCases } = await scope(orgSlug, context);
    const deleted = await andRefresh(useCases.deleteCustomRole.execute(input, ctx));
    return deleted.ok ? ok({ deleted: true }) : deleted;
  },
  { name: 'team.deleteRole' },
);
