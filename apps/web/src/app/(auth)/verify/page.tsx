import { Button } from '@pravah/ui-web/components/button';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { VerifyCodeForm } from '@/features/auth/components/verify-code-form';
import { AUTH_ROUTES } from '@/features/auth/lib/destinations';
import { maskTarget } from '@/features/auth/lib/pending-verification';
import { readPendingVerification } from '@/features/auth/server/request-state';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.verify');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The "code sent" step of phone OTP, e-mail links and sign-up confirmation. Who is waiting comes
 * from the short-lived httpOnly cookie the sending action wrote, never from the URL.
 */
export default async function VerifyPage() {
  const [pending, t] = await Promise.all([readPendingVerification(), getTranslations('auth')]);
  if (!pending) {
    return (
      <AuthPageFrame title={t('verify.emptyTitle')} description={t('verify.emptyDescription')}>
        <Button asChild fullWidth>
          <Link href={AUTH_ROUTES.signIn as Route}>{t('signIn.title')}</Link>
        </Button>
      </AuthPageFrame>
    );
  }
  const target = maskTarget(pending);
  const description =
    pending.channel === 'sms'
      ? t('verify.descriptionSms', { target })
      : pending.confirmation
        ? t('verify.descriptionConfirm', { target })
        : t('verify.descriptionEmail', { target });
  return (
    <AuthPageFrame
      title={pending.confirmation ? t('verify.confirmTitle') : t('verify.title')}
      description={description}
    >
      <VerifyCodeForm channel={pending.channel} purpose={pending.purpose} sentAt={pending.sentAt} />
    </AuthPageFrame>
  );
}
