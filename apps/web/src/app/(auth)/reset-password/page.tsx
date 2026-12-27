import { Button } from '@pravah/ui-web/components/button';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { ResetPasswordForm } from '@/features/auth/components/password-recovery-forms';
import { AUTH_ROUTES } from '@/features/auth/lib/destinations';
import { getSession } from '@/server/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.resetPassword');
  return { title: t('title'), robots: { index: false } };
}

/**
 * Reached from the reset e-mail through `/auth/callback`, which opened a recovery session. Without
 * a session the link was used or has expired, so the page offers a new one instead of a form.
 */
export default async function ResetPasswordPage() {
  const [session, t] = await Promise.all([getSession(), getTranslations('auth.resetPassword')]);
  if (!session) {
    return (
      <AuthPageFrame title={t('expiredTitle')} description={t('expiredDescription')}>
        <Button asChild fullWidth>
          <Link href={AUTH_ROUTES.forgotPassword as Route}>{t('requestNew')}</Link>
        </Button>
      </AuthPageFrame>
    );
  }
  return (
    <AuthPageFrame title={t('title')} description={t('description')}>
      <ResetPasswordForm />
    </AuthPageFrame>
  );
}
