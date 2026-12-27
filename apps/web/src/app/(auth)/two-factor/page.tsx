import type { Metadata, Route } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { SwitchAccountButton } from '@/features/auth/components/switch-account-button';
import { TwoFactorForm } from '@/features/auth/components/two-factor-form';
import { AUTH_ROUTES, nextFromSearchParam } from '@/features/auth/lib/destinations';
import { needsSecondFactor } from '@/lib/auth/assurance';
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/routing/paths';
import { requireUser } from '@/server/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.twoFactor');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The TOTP challenge between the first factor and the rest of the app. Accounts without a verified
 * factor, and sessions that already passed it (assurance level 2), go straight on.
 */
export default async function TwoFactorPage({ searchParams }: PageProps<'/two-factor'>) {
  const params = await searchParams;
  const next = nextFromSearchParam(params.next);
  // The challenge page passes its own path, so `requireUser` returns the session it verified.
  const session = await requireUser(AUTH_ROUTES.twoFactor);
  if (!needsSecondFactor(session)) redirect((next ?? DEFAULT_SIGNED_IN_PATH) as Route);
  const t = await getTranslations('auth.twoFactor');
  return (
    <AuthPageFrame
      title={t('title')}
      description={t('description')}
      footer={<SwitchAccountButton label={t('signOut')} next={next} />}
    >
      <TwoFactorForm next={next} />
    </AuthPageFrame>
  );
}
