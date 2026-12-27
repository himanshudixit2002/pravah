'use client';

import { useTranslations } from 'next-intl';
import type { TeamPageData } from '../server/load-team';
import { MembersTable } from './members-table';
import { PendingInvites } from './pending-invites';

/** The team page body: members, then pending invitations for those who manage the team. */
export function TeamView({
  orgSlug,
  members,
  invites,
  roles,
  roleOptions,
  branches,
  canManage,
  timeZone,
}: Omit<TeamPageData, 'defaultRoleId'>) {
  const t = useTranslations('dashboard.company.team');
  const roleLabels = Object.fromEntries(roleOptions.map((role) => [role.id, role.label]));
  for (const role of roles) roleLabels[role.id] ??= role.name;
  return (
    <div className="grid gap-8">
      <section aria-labelledby="team-members" className="grid gap-3">
        <h2 id="team-members" className="font-display text-lg font-semibold">
          {t('membersTitle', { count: members.length })}
        </h2>
        <MembersTable
          orgSlug={orgSlug}
          members={members}
          roles={roleOptions}
          branches={branches}
          canManage={canManage}
          timeZone={timeZone}
        />
      </section>
      {canManage ? (
        <section aria-labelledby="team-invites" className="grid gap-3">
          <h2 id="team-invites" className="font-display text-lg font-semibold">
            {t('invitesTitle', { count: invites.length })}
          </h2>
          <PendingInvites
            orgSlug={orgSlug}
            invites={invites}
            roleLabels={roleLabels}
            timeZone={timeZone}
          />
        </section>
      ) : null}
    </div>
  );
}
