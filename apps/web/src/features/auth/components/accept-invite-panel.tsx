'use client';

import { Button } from '@pravah/ui-web/components/button';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { acceptInvite, signOutAndReturn } from '../server/actions';
import { AuthAlert } from './auth-alert';

export interface AcceptInvitePanelProps {
  readonly token: string;
  /** E-mail or phone of the signed-in account, so a wrong account is easy to spot. */
  readonly identifier: string;
}

/** Signed in: accept the invitation (the server checks it is addressed to this account). */
export function AcceptInvitePanel({ token, identifier }: AcceptInvitePanelProps) {
  const t = useTranslations('auth.invite');
  const [error, setError] = useState<string | null>(null);
  const [accepting, startAccept] = useTransition();
  const [signingOut, startSignOut] = useTransition();

  const accept = () => {
    setError(null);
    startAccept(async () => {
      const result = await acceptInvite({ token });
      if (!result.ok) setError(result.error.message);
    });
  };

  const switchAccount = () => {
    startSignOut(async () => {
      const result = await signOutAndReturn({ next: `/invite/${token}` });
      if (!result.ok) setError(result.error.message);
    });
  };

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{t('signedInAs', { identifier })}</p>
      {error ? (
        <AuthAlert tone="error" className="mb-0">
          {error}
        </AuthAlert>
      ) : null}
      <Button type="button" fullWidth onClick={accept} loading={accepting}>
        {t('accept')}
      </Button>
      <div className="grid gap-1 text-center text-sm text-muted-foreground">
        <p>{t('wrongAccount')}</p>
        <Button
          type="button"
          variant="link"
          onClick={switchAccount}
          loading={signingOut}
          className="justify-self-center"
        >
          {t('signOut')}
        </Button>
      </div>
    </div>
  );
}
