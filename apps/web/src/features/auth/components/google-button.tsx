'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@pravah/ui-web/components/tooltip';
import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';
import { startGoogleSignIn } from '../server/actions';

/** Google's four-colour "G", as its brand guidelines ask for on sign-in buttons. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.09V7.07H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.6 10.6 0 0 0 12 1 11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

export interface GoogleButtonProps {
  readonly next: string | null;
  readonly purpose: 'sign-in' | 'sign-up';
  /** False when the auth server has no Google credentials: the button explains, never fails. */
  readonly available: boolean;
}

/** Starts Google sign-in; the browser leaves for Google and returns through `/auth/callback`. */
export function GoogleButton({ next, purpose, available }: GoogleButtonProps) {
  const t = useTranslations('auth.google');
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setError(null);
    startTransition(async () => {
      const result = await startGoogleSignIn({ next, purpose });
      if (!result.ok) setError(result.error.message);
    });
  };

  const button = (
    <Button
      type="button"
      variant="outline"
      fullWidth
      onClick={start}
      loading={pending}
      disabled={!available}
      leadingIcon={<GoogleMark />}
    >
      {t('continue')}
    </Button>
  );

  if (!available) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          {/* A disabled button gets no pointer or focus events; the wrapper shows the reason. */}
          <span
            tabIndex={0}
            className="block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {button}
          </span>
        </TooltipTrigger>
        <TooltipContent>{t('unavailable')}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className="grid gap-2">
      {button}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
