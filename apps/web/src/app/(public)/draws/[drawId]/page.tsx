import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';
import { NotConnectedState } from '@/features/public/components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadDraw } from '@/features/public/data/queries';
import { DrawView } from '@/features/public/draws/draw-view';
import { drawPath } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';

type DrawPageProps = PageProps<'/draws/[drawId]'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const read = cache(async (drawId: string) => {
  if (!UUID.test(drawId)) notFound();
  const draw = await loadDraw(drawId);
  if (draw.status === 'ready' && draw.value === null) notFound();
  return draw;
});

export async function generateMetadata({ params }: DrawPageProps): Promise<Metadata> {
  const { drawId } = await params;
  const [draw, t, tWinners] = await Promise.all([read(drawId), getTranslations('public.draw'), getTranslations('public.winners')]);
  if (draw.status !== 'ready' || !draw.value) return buildPageMetadata({ title: tWinners('title'), path: drawPath(drawId), noIndex: true });
  return buildPageMetadata({
    title: t('metaTitle', { name: draw.value.name }),
    description: t('metaDescription', { name: draw.value.name, business: draw.value.business.name }),
    path: drawPath(drawId),
  });
}

/** `/draws/[drawId]`: a lucky draw's live page. */
export default async function DrawPage({ params }: DrawPageProps) {
  const { drawId } = await params;
  const draw = await read(drawId);
  if (draw.status === 'not-connected' || !draw.value) {
    const t = await getTranslations('public.winners');
    return (
      <>
        <PublicPageHeader title={t('title')} />
        <PublicPageBody>
          <NotConnectedState size="lg" />
        </PublicPageBody>
      </>
    );
  }
  return <DrawView draw={draw.value} />;
}
