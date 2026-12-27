import { Button } from '@pravah/ui-web/components/button';
import { ArrowRight } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ROUTES } from '@/lib/routing/paths';

/**
 * Home. The hero states the product; the discovery sections (categories, featured businesses,
 * live campaigns, winners ticker, nearby) arrive with the public marketplace surface.
 */
export default async function HomePage() {
  const t = await getTranslations('public.home');
  return (
    <section className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(1200px_600px_at_10%_-10%,rgb(42_150_132/0.35),transparent_60%),radial-gradient(900px_500px_at_100%_0%,rgb(253_127_16/0.28),transparent_55%)]"
      />
      <div className="mx-auto flex w-full max-w-screen-xl flex-col items-start gap-6 px-4 py-20 sm:px-6 sm:py-28 lg:py-36">
        <p className="text-sm font-semibold tracking-wide text-primary uppercase">{t('eyebrow')}</p>
        <h1 className="max-w-3xl font-display text-4xl leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
          {t('title')}
        </h1>
        <p className="max-w-2xl text-lg text-pretty text-muted-foreground sm:text-xl">
          {t('description')}
        </p>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg" trailingIcon={<ArrowRight />}>
            <Link href={'/businesses' as Route}>{t('explore')}</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href={ROUTES.dashboardPicker as Route}>{t('forBusiness')}</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
