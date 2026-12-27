'use client';

import { type MfaFactorDto } from '@pravah/identity-access';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { TotpEnrollment } from '@/features/auth/components/totp-enrollment';
import { settleAction } from '../../shared/use-server-action';
import { twoFactorState } from '../model';
import { removeTwoFactorMethod } from '../server/actions';

export interface TwoFactorSectionProps {
  readonly factors: readonly MfaFactorDto[];
  /** Pre-formatted "added on" dates per factor id, in the customer's zone. */
  readonly addedOn: Readonly<Record<string, string>>;
}

/**
 * Two-step verification: set up an authenticator app (the auth surface's enrolment with its QR
 * code), see what protects the account, remove it. Abandoned setups are listed so a new one can
 * start (Supabase refuses a second factor with the same name).
 */
export function TwoFactorSection({ factors, addedOn }: TwoFactorSectionProps) {
  const t = useTranslations('customer.settings.twoFactor');
  const router = useRouter();
  const state = twoFactorState(factors);
  const [confirming, setConfirming] = useState<MfaFactorDto | null>(null);
  const verified = confirming?.status === 'verified';

  const describe = (factor: MfaFactorDto): string => {
    if (factor.status !== 'verified') return t('unfinished');
    const date = addedOn[factor.id];
    return date ? t('addedOn', { date }) : t('active');
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {state.enabled ? (
          <Badge variant="success" icon={<ShieldCheck />}>
            {t('on')}
          </Badge>
        ) : (
          <Badge variant="secondary" icon={<ShieldOff />}>
            {t('off')}
          </Badge>
        )}
      </div>
      {state.verified.length + state.pending.length > 0 ? (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {[...state.verified, ...state.pending].map((factor) => (
            <li key={factor.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{factor.friendlyName ?? t('authenticator')}</p>
                <p className="text-xs text-muted-foreground">{describe(factor)}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                leadingIcon={<Trash2 />}
                onClick={() => setConfirming(factor)}
              >
                {factor.status === 'verified' ? t('remove') : t('discard')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {state.enabled ? null : <TotpEnrollment onEnabled={() => router.refresh()} />}
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title={verified ? t('removeTitle') : t('discardTitle')}
        description={verified ? t('removeDescription') : t('discardDescription')}
        confirmLabel={verified ? t('remove') : t('discard')}
        destructive={verified}
        onConfirm={async () => {
          if (!confirming) return;
          await settleAction(
            () => removeTwoFactorMethod({ factorId: confirming.id }),
            () => setConfirming(null),
          );
        }}
      />
    </div>
  );
}
