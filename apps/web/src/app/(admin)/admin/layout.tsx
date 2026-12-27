import type { Metadata } from 'next';
import { type ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { QueryProvider } from '@/components/providers/query-provider';
import { AdminShell } from '@/components/shell/area-shells';
import { requirePlatformAdmin } from '@/server/actor';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('nav.admin');
  return {
    title: { default: t('title'), template: `%s · ${t('title')}` },
    robots: { index: false },
  };
}

/** The platform admin console: platform admins only (everyone else gets a 404). */
export default async function AdminLayout({ children }: { readonly children: ReactNode }) {
  const actor = await requirePlatformAdmin();
  const user = actor.session.user;
  return (
    <AdminShell
      user={{
        identifier: user.email ?? user.phone ?? '',
        isPlatformAdmin: true,
        showAccountant: false,
      }}
    >
      <QueryProvider>{children}</QueryProvider>
    </AdminShell>
  );
}
