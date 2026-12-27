import type { Metadata } from 'next';
import { type ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { QueryProvider } from '@/components/providers/query-provider';
import { PublicHeader } from '@/components/shell/public-header';
import { AccountNav } from '@/components/shell/section-nav';
import { ROUTES } from '@/lib/routing/paths';
import { requireSignedInActor } from '@/server/actor';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('customer.layout');
  return {
    title: { default: t('title'), template: `%s · ${t('title')}` },
    robots: { index: false },
  };
}

/** The customer account: everything a shopper has across businesses, behind sign-in. */
export default async function AccountLayout({ children }: { readonly children: ReactNode }) {
  await requireSignedInActor(ROUTES.account);
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <div className="mx-auto grid w-full max-w-screen-xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-10 lg:py-10">
        <AccountNav />
        <main id="main-content" tabIndex={-1} className="flex min-w-0 flex-col outline-none">
          <QueryProvider>{children}</QueryProvider>
        </main>
      </div>
    </div>
  );
}
