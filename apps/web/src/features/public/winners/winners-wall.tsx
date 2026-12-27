import { formatDate } from '@/i18n/format';
import { Card } from '@pravah/ui-web/components/card';
import { EmptyState } from '@pravah/ui-web/components/empty-state';
import { ShieldCheck, Trophy } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { NotConnectedState } from '../components/not-connected-state';
import { PublicImage } from '../components/public-image';
import { type Loaded } from '../model/loaded';
import { businessPath, drawVerifyPath } from '../model/paths';
import { type WinnerView } from '../model/types';

/**
 * A winners wall (SPEC "Winners"): masked names, prizes and dates, with opt-in photos, a link to
 * the business and to the draw's public verification page.
 */
export async function WinnersWall({ winners, showBusiness }: { readonly winners: Loaded<readonly WinnerView[]>; readonly showBusiness: boolean }) {
  const [t, locale] = await Promise.all([getTranslations('public.winners'), getLocale()]);
  if (winners.status === 'not-connected') return <NotConnectedState section={t('title')} />;
  if (winners.value.length === 0) {
    return <EmptyState size="lg" icon={<Trophy aria-hidden="true" />} title={t('empty.title')} description={t('empty.description')} />;
  }
  return (
    <div className="space-y-6">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {winners.value.map((winner) => (
          <li key={winner.id}>
            <Card className="flex h-full gap-4 p-5">
              <div className="relative size-14 shrink-0 overflow-hidden rounded-full bg-accent/15">
                {winner.photo ? (
                  <PublicImage image={winner.photo} name={winner.maskedName} sizes="56px" rounded="rounded-full" />
                ) : (
                  <span aria-hidden="true" className="flex size-full items-center justify-center text-accent">
                    <Trophy className="size-6" />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-display text-base font-semibold text-foreground">
                  {winner.maskedName} <span className="font-normal text-muted-foreground">{t('won', { prize: winner.prizeName })}</span>
                </p>
                {showBusiness && winner.business ? (
                  <Link
                    href={businessPath(winner.business.slug) as Route}
                    className="inline-flex rounded-sm text-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {winner.business.name}
                  </Link>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  <time dateTime={winner.announcedAt}>{t('drawn', { date: formatDate(winner.announcedAt, { locale }) })}</time>
                </p>
                <Link
                  href={drawVerifyPath(winner.drawId) as Route}
                  className="inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  {t('verify')}
                </Link>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{t('privacy')}</p>
    </div>
  );
}
