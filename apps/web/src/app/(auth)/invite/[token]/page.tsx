import { Phone } from '@pravah/kernel';
import { Button } from '@pravah/ui-web/components/button';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AcceptInvitePanel } from '@/features/auth/components/accept-invite-panel';
import { AuthPageFrame } from '@/features/auth/components/auth-page-frame';
import { AUTH_ROUTES, withNext } from '@/features/auth/lib/destinations';
import { AcceptInviteSchema } from '@/features/auth/schemas';
import { needsSecondFactor } from '@/lib/auth/assurance';
import { twoFactorPathFor } from '@/lib/routing/redirect';
import { getSession } from '@/server/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('auth.invite');
  return { title: t('title'), robots: { index: false } };
}

function identifierOf(user: { readonly email: string | null; readonly phone: string | null }) {
  if (user.email) return user.email;
  const phone = user.phone ? Phone.create(user.phone) : null;
  return phone?.ok
    ? `+${phone.value.dialCode} ${phone.value.formatNational()}`
    : (user.phone ?? '');
}

/**
 * The link in an invitation e-mail or SMS. Signed-out visitors sign in or sign up first and come
 * back here (`next`); the organizations module checks the invite is addressed to this account.
 */
export default async function InvitePage({ params }: PageProps<'/invite/[token]'>) {
  const { token } = await params;
  if (!AcceptInviteSchema.safeParse({ token }).success) notFound();
  const [session, t] = await Promise.all([getSession(), getTranslations('auth.invite')]);
  const back = `/invite/${encodeURIComponent(token)}`;
  if (!session) {
    return (
      <AuthPageFrame title={t('title')} description={t('signedOutDescription')}>
        <div className="grid gap-3">
          <Button asChild fullWidth>
            <Link href={withNext(AUTH_ROUTES.signIn, back) as Route}>{t('signIn')}</Link>
          </Button>
          <Button asChild fullWidth variant="outline">
            <Link href={withNext(AUTH_ROUTES.signUp, back) as Route}>{t('signUp')}</Link>
          </Button>
        </div>
      </AuthPageFrame>
    );
  }
  // Accepting joins a business: an account with a second factor answers it first.
  if (needsSecondFactor(session)) redirect(twoFactorPathFor(back) as Route);
  return (
    <AuthPageFrame title={t('title')} description={t('description')}>
      <AcceptInvitePanel token={token} identifier={identifierOf(session.user)} />
    </AuthPageFrame>
  );
}
