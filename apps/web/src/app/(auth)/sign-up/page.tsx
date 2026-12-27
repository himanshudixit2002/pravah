import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthAlert } from '@/features/auth/components/auth-alert';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { SignUpPanel } from '@/features/auth/components/sign-up-forms';
import { AUTH_ROUTES, nextFromSearchParam, withNext } from '@/features/auth/lib/destinations';
import { isAuthMethod } from '@/features/auth/lib/methods';
import { getAuthProviders } from '@/features/auth/server/auth-providers';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signUp');
  return { title: t('title'), description: t('description'), robots: { index: false } };
}

/** One account for shoppers and business owners; new accounts continue to onboarding by default. */
export default async function SignUpPage({ searchParams }: PageProps<'/sign-up'>) {
  const [params, t, providers] = await Promise.all([
    searchParams,
    getTranslations('auth.signUp'),
    getAuthProviders(),
  ]);
  const next = nextFromSearchParam(params.next);
  const method =
    typeof params.method === 'string' && isAuthMethod(params.method) ? params.method : undefined;
  return (
    <AuthPageFrame
      title={t('title')}
      description={t('description')}
      footer={
        <>
          <span>{t('haveAccount')}</span>
          <Link
            href={withNext(AUTH_ROUTES.signIn, next) as Route}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('signInLink')}
          </Link>
        </>
      }
    >
      {providers.signUp ? (
        <SignUpPanel
          next={next}
          providers={providers}
          {...(method ? { defaultMethod: method } : {})}
        />
      ) : (
        <AuthAlert tone="error" className="mb-0">
          {t('closed')}
        </AuthAlert>
      )}
    </AuthPageFrame>
  );
}
