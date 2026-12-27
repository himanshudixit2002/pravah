import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import { getTranslations } from 'next-intl/server';
import { Skeleton } from '@pravah/ui-web/components/skeleton';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('public.design');
  return { title: t('title'), description: t('description'), robots: { index: false } };
}

/** The whole design system is a large client bundle: load it only on this page, after the shell. */
const Playground = dynamic(
  () => import('@/components/playground/playground').then((loaded) => loaded.Playground),
  { loading: () => <Skeleton className="h-96 w-full rounded-xl" /> },
);

/** `/design`: the component playground (every ui-web component in every state, both themes). */
export default async function DesignPlaygroundPage() {
  const t = await getTranslations('public.design');
  return (
    <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{t('title')}</h1>
        <p className="max-w-2xl text-muted-foreground">{t('description')}</p>
      </header>
      <Playground />
    </div>
  );
}
