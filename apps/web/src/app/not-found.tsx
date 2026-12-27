import { Button } from '@pravah/ui-web/components/button';
import { Compass } from 'lucide-react';
import type { Metadata } from 'next';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyPageState } from '@/components/states/empty-page-state';
import { ROUTES } from '@/lib/routing/paths';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common.notFound');
  return { title: t('title'), robots: { index: false } };
}

/** Unknown URLs, missing records and pages the viewer may not see (they never learn which). */
export default async function NotFound() {
  const [t, tActions] = await Promise.all([
    getTranslations('common.notFound'),
    getTranslations('common.actions'),
  ]);
  return (
    <main id="main-content" className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4">
      <EmptyPageState
        icon={<Compass />}
        title={t('title')}
        description={t('description')}
        action={
          <Button asChild>
            <Link href={ROUTES.home as Route}>{tActions('goHome')}</Link>
          </Button>
        }
      />
    </main>
  );
}
