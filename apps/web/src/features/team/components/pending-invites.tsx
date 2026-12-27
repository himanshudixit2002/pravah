'use client';

import type { InviteDto } from '@pravah/organizations';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Mail, Phone } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useActionRunner } from '@/features/company/shared/use-action-runner';
import { formatDate } from '@/i18n/format';
import { revokeInvite } from '../actions';

/** Invitations still waiting for an answer, with their role, expiry and a revoke button. */
export function PendingInvites({
  orgSlug,
  invites,
  roleLabels,
  timeZone,
}: {
  readonly orgSlug: string;
  readonly invites: readonly InviteDto[];
  readonly roleLabels: Readonly<Record<string, string>>;
  readonly timeZone: string;
}) {
  const t = useTranslations('dashboard.company.team.invites');
  const locale = useLocale();
  const { run } = useActionRunner();
  const [revoking, setRevoking] = useState<InviteDto | null>(null);

  if (invites.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  }
  const contactOf = (invite: InviteDto) => invite.email ?? invite.phone ?? '';

  return (
    <>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                {invite.email ? (
                  <Mail aria-hidden="true" className="size-4" />
                ) : (
                  <Phone aria-hidden="true" className="size-4" />
                )}
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium">{contactOf(invite)}</p>
                <p className="text-xs text-muted-foreground">
                  {t('expires', { date: formatDate(invite.expiresAt, { locale, timeZone }) })}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Badge variant="secondary">{roleLabels[invite.roleId] ?? t('unknownRole')}</Badge>
              <Button variant="ghost" size="sm" onClick={() => setRevoking(invite)}>
                {t('revoke')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => (open ? null : setRevoking(null))}
        title={t('revokeTitle', { contact: revoking ? contactOf(revoking) : '' })}
        description={t('revokeHint')}
        confirmLabel={t('revoke')}
        destructive
        onConfirm={() => {
          const invite = revoking;
          if (!invite) return;
          run(() => revokeInvite({ orgSlug, input: { inviteId: invite.id } }), {
            success: t('revoked'),
            onSuccess: () => setRevoking(null),
          });
        }}
      />
    </>
  );
}
