import type { Metadata } from 'next';
import { type ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { QueryProvider } from '@/components/providers/query-provider';
import { AccountantShell } from '@/components/shell/area-shells';
import { ROUTES } from '@/lib/routing/paths';
import { requireSignedInActor } from '@/server/actor';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('dashboard.accountant');
  return {
    title: { default: t('title'), template: `%s · ${t('title')}` },
    robots: { index: false },
  };
}

/**
 * The accountant workspace (no organization in the URL): a practice view over every business the
 * user keeps books for. Which clients appear is decided per organization by their memberships.
 */
export default async function AccountantLayout({ children }: { readonly children: ReactNode }) {
  const actor = await requireSignedInActor(ROUTES.accountant);
  const user = actor.session.user;
  return (
    <AccountantShell
      user={{
        identifier: user.email ?? user.phone ?? '',
        isPlatformAdmin: actor.isPlatformAdmin,
        showAccountant: true,
      }}
    >
      <QueryProvider>{children}</QueryProvider>
    </AccountantShell>
  );
}
