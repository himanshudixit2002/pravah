'use client';

import { Avatar, AvatarFallback } from '@pravah/ui-web/components/avatar';
import { Badge } from '@pravah/ui-web/components/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@pravah/ui-web/components/table';
import { useLocale, useTranslations } from 'next-intl';
import { roleLabelKey } from '@/components/dashboard/roles';
import { formatDate } from '@/i18n/format';
import type { MemberRow } from '../members-view';
import type { BranchOption } from './branch-scope-field';
import { MemberActions } from './member-actions';

const STATUS_VARIANT = { active: 'success', invited: 'info', suspended: 'warning' } as const;

export interface MembersTableProps {
  readonly orgSlug: string;
  readonly members: readonly MemberRow[];
  readonly roles: readonly { readonly id: string; readonly label: string }[];
  readonly branches: readonly BranchOption[];
  readonly canManage: boolean;
  readonly timeZone: string;
}

/** Every seat with its role, branch scope, status and join date; row actions for managers. */
export function MembersTable({
  orgSlug,
  members,
  roles,
  branches,
  canManage,
  timeZone,
}: MembersTableProps) {
  const t = useTranslations('dashboard.company.team');
  const tRoles = useTranslations('dashboard.roles');
  const tCommon = useTranslations('dashboard.company.common');
  const locale = useLocale();

  const labelOf = (member: MemberRow) =>
    member.isYou ? tCommon('you') : (member.title ?? t('memberReference', { reference: member.reference }));
  const roleOf = (member: MemberRow) =>
    member.isSystemRole ? tRoles(roleLabelKey(member.roleKey)) : member.roleName;

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('columns.member')}</TableHead>
            <TableHead>{t('columns.role')}</TableHead>
            <TableHead className="hidden md:table-cell">{t('columns.branches')}</TableHead>
            <TableHead className="hidden sm:table-cell">{t('columns.status')}</TableHead>
            <TableHead className="hidden lg:table-cell">{t('columns.joined')}</TableHead>
            {canManage ? (
              <TableHead className="w-12">
                <span className="sr-only">{t('columns.actions')}</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => {
            const label = labelOf(member);
            return (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Avatar size="sm">
                      <AvatarFallback>{label.slice(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{label}</p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {member.isOwnerOfRecord ? t('ownerOfRecord') : member.reference}
                      </p>
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={member.roleKey === 'owner' ? 'accent' : 'secondary'}>
                    {roleOf(member)}
                  </Badge>
                </TableCell>
                <TableCell className="hidden max-w-56 truncate md:table-cell">
                  {member.branchNames === null
                    ? tCommon('allBranches')
                    : member.branchNames.join(', ')}
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Badge variant={STATUS_VARIANT[member.status]} dot>
                    {t(`status.${member.status}`)}
                  </Badge>
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">
                  {formatDate(member.joinedAt, { locale, timeZone })}
                </TableCell>
                {canManage ? (
                  <TableCell className="text-right">
                    <MemberActions
                      orgSlug={orgSlug}
                      member={member}
                      memberLabel={label}
                      roles={roles}
                      branches={branches}
                    />
                  </TableCell>
                ) : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
