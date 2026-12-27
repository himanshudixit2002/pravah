import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { Hourglass } from 'lucide-react';
import type { Metadata } from 'next';
import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { cache } from 'react';
import { NotConnectedState } from '@/features/public/components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '@/features/public/components/public-page-header';
import { loadDrawVerification } from '@/features/public/data/queries';
import { DrawVerifier } from '@/features/public/draws/draw-verifier';
import { drawPath, drawVerifyPath } from '@/features/public/model/paths';
import { buildPageMetadata } from '@/features/public/model/seo';

type VerifyPageProps = PageProps<'/draws/[drawId]/verify'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const read = cache(async (drawId: string) => {
  if (!UUID.test(drawId)) notFound();
  return loadDrawVerification(drawId);
});

export async function generateMetadata({ params }: VerifyPageProps): Promise<Metadata> {
  const { drawId } = await params;
  const [verification, t] = await Promise.all([read(drawId), getTranslations('public.verify')]);
  const name = verification.status === 'ready' && verification.value ? verification.value.draw.name : t('title');
  return buildPageMetadata({ title: t('metaTitle', { name }), description: t('description'), path: drawVerifyPath(drawId) });
}

/**
 * `/draws/[drawId]/verify`: the provably-fair check, recomputed in the visitor's browser from the
 * published proof, with the proof JSON to download.
 */
export default async function VerifyPage({ params }: VerifyPageProps) {
  const { drawId } = await params;
  const [verification, t] = await Promise.all([read(drawId), getTranslations('public.verify')]);
  const back = (
    <Link href={drawPath(drawId) as Route} className="rounded-sm text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
      {t('backToDraw')}
    </Link>
  );
  return (
    <>
      <PublicPageHeader
        title={verification.status === 'ready' && verification.value ? `${t('title')}: ${verification.value.draw.name}` : t('title')}
        description={t('description')}
        actions={back}
      />
      <PublicPageBody className="grid gap-10 lg:grid-cols-[1fr_20rem]">
        <div>
          {verification.status === 'not-connected' ? (
            <NotConnectedState size="lg" />
          ) : verification.value === null ? (
            <EmptyState size="lg" icon={<Hourglass aria-hidden="true" />} title={t('notCompleted.title')} description={t('notCompleted.description')} />
          ) : (
            <DrawVerifier
              drawId={verification.value.draw.id}
              proof={verification.value.proof}
              published={{
                seedCommitmentHash: verification.value.draw.seedCommitmentHash,
                committedEntryListHash: verification.value.draw.entryListHash,
              }}
            />
          )}
        </div>
        <aside className="space-y-3 rounded-xl border border-border bg-card p-5 text-sm lg:self-start">
          <h2 className="font-display text-base font-semibold">{t('howItWorks')}</h2>
          <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
            <li>{t('steps.seed')}</li>
            <li>{t('steps.entries')}</li>
            <li>{t('steps.digest')}</li>
            <li>{t('steps.shuffle')}</li>
          </ol>
        </aside>
      </PublicPageBody>
    </>
  );
}
