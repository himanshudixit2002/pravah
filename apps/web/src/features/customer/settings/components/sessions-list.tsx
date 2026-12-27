'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { LogOut, Monitor, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { settleAction, useServerAction } from '../../shared/use-server-action';
import { type SessionRowView } from '../model';
import { revokeAccountSession, revokeOtherAccountSessions } from '../server/actions';

export interface SessionsListProps {
  readonly sessions: readonly SessionRowView[];
}

/**
 * Where the account is signed in: this device first, then every other active session with its
 * last activity. Signing a device out revokes it at the auth provider too.
 */
export function SessionsList({ sessions }: SessionsListProps) {
  const t = useTranslations('customer.settings.sessions');
  const { pending, run } = useServerAction();
  const [confirmOthers, setConfirmOthers] = useState(false);
  const others = sessions.filter((session) => !session.isCurrent).length;

  return (
    <div className="grid gap-3">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {sessions.map((session) => {
          const Icon = session.platform === 'web' ? Monitor : Smartphone;
          const name = session.device ?? t(`platform.${session.platform}`);
          return (
            <li key={session.id} className="flex flex-wrap items-center gap-3 p-3">
              <Icon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <span className="truncate">{name}</span>
                  {session.isCurrent ? (
                    <Badge variant="success" size="sm">
                      {t('thisDevice')}
                    </Badge>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t('lastActive', { when: session.lastActive })}
                  {' · '}
                  {t('signedIn', { date: session.signedInOn })}
                  {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                </p>
              </div>
              {session.isCurrent ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leadingIcon={<LogOut />}
                  disabled={pending}
                  aria-label={t('signOutDevice', { device: name })}
                  onClick={() => run(() => revokeAccountSession({ sessionId: session.id }))}
                >
                  {t('signOut')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {others > 0 ? (
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          leadingIcon={<LogOut />}
          onClick={() => setConfirmOthers(true)}
        >
          {t('signOutOthers', { count: others })}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">{t('onlyThisDevice')}</p>
      )}
      <ConfirmDialog
        open={confirmOthers}
        onOpenChange={setConfirmOthers}
        title={t('signOutOthersTitle')}
        description={t('signOutOthersDescription')}
        confirmLabel={t('signOutOthersConfirm')}
        onConfirm={async () => {
          await settleAction(
            () => revokeOtherAccountSessions({}),
            () => setConfirmOthers(false),
          );
        }}
      />
    </div>
  );
}
