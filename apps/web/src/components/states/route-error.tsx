'use client';

import { ErrorState } from '@pravah/ui-web/components/error-state';
import { useTranslations } from 'next-intl';

export interface RouteErrorProps {
  readonly error: unknown;
  readonly retry: () => void;
}

/** Server errors arrive with a `digest` that matches the server log line; show it for support. */
export function errorDigest(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'digest' in error) {
    const digest = (error as { digest?: unknown }).digest;
    return typeof digest === 'string' ? digest : undefined;
  }
  return undefined;
}

/**
 * The body of every `error.tsx`: a friendly message, a retry that re-fetches the segment, and the
 * error digest for support. Never shows the raw message (production hides it anyway).
 */
export function RouteError({ error, retry }: RouteErrorProps) {
  const t = useTranslations('common');
  const digest = errorDigest(error);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 items-center px-4 py-16">
      <ErrorState
        className="w-full"
        title={t('errorPage.title')}
        description={t('errorPage.description')}
        onRetry={retry}
        labels={{ retry: t('actions.retry'), details: t('errorPage.details') }}
        detail={digest ? t('errorPage.reference', { digest }) : undefined}
      />
    </div>
  );
}
