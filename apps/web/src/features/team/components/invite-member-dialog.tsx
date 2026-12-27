'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@pravah/ui-web/components/dialog';
import { UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { inviteMember } from '../actions';
import type { BranchOption } from './branch-scope-field';
import { InviteMemberForm } from './invite-member-form';

export interface InviteMemberDialogProps {
  readonly orgSlug: string;
  readonly roles: readonly { readonly id: string; readonly label: string }[];
  readonly defaultRoleId?: string;
  readonly branches: readonly BranchOption[];
}

/** The team page's "Invite member" button and its dialog. */
export function InviteMemberDialog({
  orgSlug,
  roles,
  defaultRoleId,
  branches,
}: InviteMemberDialogProps) {
  const t = useTranslations('dashboard.company.team.invite');
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button leadingIcon={<UserPlus />}>{t('button')}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <InviteMemberForm
          roles={roles}
          {...(defaultRoleId ? { defaultRoleId } : {})}
          branches={branches}
          onInvite={(input) => inviteMember({ orgSlug, input })}
          onDone={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
