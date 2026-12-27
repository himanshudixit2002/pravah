'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { inviteMember } from '../actions';
import type { BranchOption } from './branch-scope-field';
import { InviteMemberForm } from './invite-member-form';

/** `/team/invite` (the command palette's "Invite team member"): the form, then back to the team. */
export function InviteMemberScreen({
  orgSlug,
  teamPath,
  roles,
  defaultRoleId,
  branches,
}: {
  readonly orgSlug: string;
  readonly teamPath: string;
  readonly roles: readonly { readonly id: string; readonly label: string }[];
  readonly defaultRoleId?: string;
  readonly branches: readonly BranchOption[];
}) {
  const router = useRouter();
  const back = () => router.push(teamPath as Route);
  return (
    <InviteMemberForm
      roles={roles}
      {...(defaultRoleId ? { defaultRoleId } : {})}
      branches={branches}
      onInvite={(input) => inviteMember({ orgSlug, input })}
      onDone={back}
      onCancel={back}
    />
  );
}
