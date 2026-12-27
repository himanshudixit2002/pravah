'use client';

import { Button } from '@pravah/ui-web/components/button';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTransition } from 'react';
import { signOutAndReturn } from '../server/actions';

export interface SwitchAccountButtonProps {
  readonly label: string;
  /** Kept through sign-in, so the flow continues with the other account. */
  readonly next: string | null;
}

/** Signs this device out and opens sign-in again (two-factor screen, invitations). */
export function SwitchAccountButton({ label, next }: SwitchAccountButtonProps) {
  const [pending, startTransition] = useTransition();
  const switchAccount = () => {
    startTransition(async () => {
      const result = await signOutAndReturn({ next });
      if (!result.ok) toast.error(result.error.message);
    });
  };
  return (
    <Button type="button" variant="link" onClick={switchAccount} loading={pending}>
      {label}
    </Button>
  );
}
