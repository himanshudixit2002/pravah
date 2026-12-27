import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthAlert } from '@/features/auth/components/auth-alert';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { SignInPanel } from '@/features/auth/components/sign-in-panel';
import { AUTH_ROUTES, nextFromSearchParam, withNext } from '@/features/auth/lib/destinations';
import { isAuthMethod } from '@/features/auth/lib/methods';
import { getAuthProviders } from '@/features/auth/server/auth-providers';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.signIn');
  return { title: t('title'), description: t('description'), robots: { index: false } };
}

/**
 * Sign in with a password, an e-mail link, a phone code or Google. The proxy sends visitors of
 * protected pages here with `?next=`; `/auth/callback` sends failed links back with `?error=`.
 */
export default async function SignInPage({ searchParams }: PageProps<'/sign-in'>) {
  const [params, t, providers] = await Promise.all([
    searchParams,
    getTranslations('auth'),
    getAuthProviders(),
  ]);
  const next = nextFromSearchParam(params.next);
  const method =
    typeof params.method === 'string' && isAuthMethod(params.method) ? params.method : undefined;
  return (
    <AuthPageFrame
      title={t('signIn.title')}
      description={t('signIn.description')}
      footer={
        <>
          <span>{t('signIn.noAccount')}</span>
          <Link
            href={withNext(AUTH_ROUTES.signUp, next) as Route}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('signIn.createAccount')}
          </Link>
        </>
      }
    >
      {params.error === 'callback' ? (
        <AuthAlert tone="error">{t('callbackFailed')}</AuthAlert>
      ) : null}
      <SignInPanel
        next={next}
        providers={providers}
        {...(method ? { defaultMethod: method } : {})}
      />
    </AuthPageFrame>
  );
}
