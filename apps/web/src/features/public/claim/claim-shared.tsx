'use client';

import { Button } from '@pravah/ui-web/components/button';
import { CheckCircle2, LogIn } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { type z } from 'zod';
import { signInPathFor } from '@/lib/routing/redirect';
import { isClaimErrorCode, type ClaimErrorCode } from '../model/claim-schemas';
import { PUBLIC_NOT_CONNECTED } from '../model/loaded';

export type FieldErrors = Readonly<Record<string, ClaimErrorCode>>;

/** The first claim error code per field from a failed parse (unknown messages are ignored). */
export function claimFieldErrors(error: z.ZodError): FieldErrors {
  const errors: Record<string, ClaimErrorCode> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && errors[field] === undefined && isClaimErrorCode(issue.message)) errors[field] = issue.message;
  }
  return errors;
}

/** A field's translated error, wired to the input through `aria-describedby`. */
export function FieldError({ id, code }: { readonly id: string; readonly code: ClaimErrorCode | undefined }) {
  const t = useTranslations('public.claim.errors');
  if (!code) return null;
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {t(code)}
    </p>
  );
}

/** The message for a refused submission: "opens soon" while rewards is not wired, else the server's. */
export function useSubmitErrorMessage(): (error: { readonly code: string; readonly message: string }) => string {
  const t = useTranslations('public.claim');
  return (error) => (error.code === PUBLIC_NOT_CONNECTED ? t('notConnected') : error.message || t('failed'));
}

/** Signed-out visitors see this instead of the submit button: sign in, then come straight back. */
export function SignInToClaim({ returnPath }: { readonly returnPath: string }) {
  const t = useTranslations('public.claim');
  return (
    <div className="space-y-2">
      <Button asChild size="lg" leadingIcon={<LogIn />}>
        <Link href={signInPathFor(returnPath) as Route}>{t('signIn')}</Link>
      </Button>
      <p className="text-xs text-muted-foreground">{t('signInHint')}</p>
    </div>
  );
}

export function ClaimSuccess({ onAnother }: { readonly onAnother: () => void }) {
  const t = useTranslations('public.claim.success');
  return (
    <div role="status" className="flex flex-col items-center gap-4 rounded-2xl border border-success/30 bg-success/5 p-8 text-center">
      <CheckCircle2 aria-hidden="true" className="size-12 text-success" />
      <div className="space-y-1">
        <p className="font-display text-xl font-bold text-foreground">{t('title')}</p>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href={'/account/claims' as Route}>{t('viewClaims')}</Link>
        </Button>
        <Button type="button" variant="outline" onClick={onAnother}>
          {t('another')}
        </Button>
      </div>
    </div>
  );
}

export function FormMessage({ children }: { readonly children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">
      {children}
    </p>
  );
}
