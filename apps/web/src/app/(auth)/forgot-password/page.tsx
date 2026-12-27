import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { ForgotPasswordForm } from '@/features/auth/components/password-recovery-forms';
import { AUTH_ROUTES } from '@/features/auth/lib/destinations';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.forgotPassword');
  return { title: t('title'), description: t('description'), robots: { index: false } };
}

/** E-mails a reset link; the page never says whether the address has an account. */
export default async function ForgotPasswordPage() {
  const t = await getTranslations('auth.forgotPassword');
  return (
    <AuthPageFrame
      title={t('title')}
      description={t('description')}
      footer={
        <Link
          href={AUTH_ROUTES.signIn as Route}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('backToSignIn')}
        </Link>
      }
    >
      <ForgotPasswordForm />
    </AuthPageFrame>
  );
}
