'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Building2, Ellipsis, PauseCircle, PlayCircle, ShieldCheck, UserMinus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useActionRunner } from '@/features/company/shared/use-action-runner';
import { changeMemberRole, removeMember, setMemberBranches, setMemberSuspended } from '../actions';
import type { MemberRow } from '../members-view';
import { BranchScopeField, type BranchOption } from './branch-scope-field';

type Dialogs = 'role' | 'branches' | 'remove' | 'suspend' | null;

export interface MemberActionsProps {
  readonly orgSlug: string;
  readonly member: MemberRow;
  readonly memberLabel: string;
  readonly roles: readonly { readonly id: string; readonly label: string }[];
  readonly branches: readonly BranchOption[];
}

/**
 * Change role, branch access, suspend or reactivate, and remove one member. The owner of record and
 * the viewer themselves cannot be suspended or removed from here (the module refuses it too).
 */
export function MemberActions({ orgSlug, member, memberLabel, roles, branches }: MemberActionsProps) {
  const t = useTranslations('dashboard.company.team.actions');
  const tActions = useTranslations('common.actions');
  const { pending, run } = useActionRunner();
  const [open, setOpen] = useState<Dialogs>(null);
  const [roleId, setRoleId] = useState(member.roleId);
  const [branchIds, setBranchIds] = useState<string[] | null>(
    member.branchIds === null ? null : [...member.branchIds],
  );
  const ref = { memberId: member.id, expectedVersion: member.version };
  const protectedSeat = member.isOwnerOfRecord || member.isYou;
  const close = () => setOpen(null);

  const saveRole = () =>
    run(() => changeMemberRole({ orgSlug, input: { ...ref, roleId } }), {
      success: t('roleChanged', { member: memberLabel }),
      onSuccess: close,
    });
  const saveBranches = () =>
    run(() => setMemberBranches({ orgSlug, input: { ...ref, branchIds } }), {
      success: t('branchesChanged', { member: memberLabel }),
      onSuccess: close,
    });
  const toggleSuspended = () =>
    run(
      () =>
        setMemberSuspended({ orgSlug, input: ref, suspended: member.status !== 'suspended' }),
      {
        success:
          member.status === 'suspended'
            ? t('reactivated', { member: memberLabel })
            : t('suspended', { member: memberLabel }),
        onSuccess: close,
      },
    );
  const remove = () =>
    run(() => removeMember({ orgSlug, input: ref }), {
      success: t('removed', { member: memberLabel }),
      onSuccess: close,
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('menu', { member: memberLabel })}>
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setOpen('role')} disabled={member.isOwnerOfRecord}>
            <ShieldCheck aria-hidden="true" />
            {t('changeRole')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setOpen('branches')}>
            <Building2 aria-hidden="true" />
            {t('branchAccess')}
          </DropdownMenuItem>
          {protectedSeat ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setOpen('suspend')}>
                {member.status === 'suspended' ? (
                  <PlayCircle aria-hidden="true" />
                ) : (
                  <PauseCircle aria-hidden="true" />
                )}
                {member.status === 'suspended' ? t('reactivate') : t('suspend')}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => setOpen('remove')}>
                <UserMinus aria-hidden="true" />
                {t('remove')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open === 'role' || open === 'branches'} onOpenChange={(next) => (next ? null : close())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {open === 'role'
                ? t('changeRoleTitle', { member: memberLabel })
                : t('branchAccessTitle', { member: memberLabel })}
            </DialogTitle>
            <DialogDescription>
              {open === 'role' ? t('changeRoleHint') : t('branchAccessHint')}
            </DialogDescription>
          </DialogHeader>
          {open === 'role' ? (
            <SimpleSelect
              aria-label={t('role')}
              value={roleId}
              onValueChange={setRoleId}
              options={roles.map((role) => ({ value: role.id, label: role.label }))}
            />
          ) : (
            <BranchScopeField branches={branches} value={branchIds} onChange={setBranchIds} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={pending}>
              {tActions('cancel')}
            </Button>
            <Button
              loading={pending}
              disabled={
                open === 'role'
                  ? roleId === member.roleId
                  : branchIds !== null && branchIds.length === 0
              }
              onClick={open === 'role' ? saveRole : saveBranches}
            >
              {tActions('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={open === 'suspend'}
        onOpenChange={(next) => (next ? null : close())}
        title={
          member.status === 'suspended'
            ? t('reactivateTitle', { member: memberLabel })
            : t('suspendTitle', { member: memberLabel })
        }
        description={member.status === 'suspended' ? t('reactivateHint') : t('suspendHint')}
        confirmLabel={member.status === 'suspended' ? t('reactivate') : t('suspend')}
        destructive={member.status !== 'suspended'}
        onConfirm={toggleSuspended}
      />
      <ConfirmDialog
        open={open === 'remove'}
        onOpenChange={(next) => (next ? null : close())}
        title={t('removeTitle', { member: memberLabel })}
        description={t('removeHint')}
        confirmLabel={t('remove')}
        destructive
        onConfirm={remove}
      />
    </>
  );
}
