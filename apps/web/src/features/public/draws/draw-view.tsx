import { formatDateTime } from '@/i18n/format';
import { palette } from '@pravah/design-tokens';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { Gift, ShieldCheck } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { PublicPageBody, PublicPageHeader } from '../components/public-page-header';
import { shortHash } from '../model/draw-proof';
import { businessPath, drawVerifyPath, PUBLIC_PATHS } from '../model/paths';
import { type DrawPublicView } from '../model/types';
import { LiveDraw } from './live-draw';

const CONFETTI_COLORS = [palette.saffron[500], palette.teal[500], palette.saffron[300], palette.teal[300]];

function Fingerprint({ label, value }: { readonly label: string; readonly value: string | null }) {
  if (!value) return null;
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs break-all text-foreground" title={value}>
        {shortHash(value, 12)}
      </dd>
    </div>
  );
}

/** `/draws/[drawId]`: the live draw with its prizes and the fairness commitments published upfront. */
export async function DrawView({ draw }: { readonly draw: DrawPublicView }) {
  const [t, tCommon, locale] = await Promise.all([getTranslations('public.draw'), getTranslations('public.common'), getLocale()]);
  return (
    <>
      <PublicPageHeader
        eyebrow={t('by', { business: draw.business.name })}
        title={draw.name}
        description={draw.scheduledAt ? t('scheduledFor', { date: formatDateTime(draw.scheduledAt, { locale }) }) : t('notScheduled')}
        breadcrumbs={[
          { label: tCommon('home'), href: PUBLIC_PATHS.home },
          { label: draw.business.name, href: businessPath(draw.business.slug) },
          { label: draw.name },
        ]}
        actions={<Badge variant={draw.status === 'completed' ? 'success' : 'secondary'} size="lg">{t(`status.${draw.status}`)}</Badge>}
      />
      <PublicPageBody className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-8">
          <LiveDraw initial={draw} confettiColors={CONFETTI_COLORS} />
          {draw.tiers.length > 0 ? (
            <section aria-labelledby="draw-prizes" className="space-y-3">
              <h2 id="draw-prizes" className="font-display text-xl font-semibold">
                {t('prizes')}
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {draw.tiers.map((tier) => (
                  <li key={tier.tierNo}>
                    <Card className="flex items-start gap-3 p-4">
                      <Gift aria-hidden="true" className="mt-0.5 size-5 text-accent" />
                      <div>
                        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t('tier', { tier: tier.tierNo })}</p>
                        <p className="font-medium text-foreground">{tier.prizeName}</p>
                        <p className="text-xs text-muted-foreground">{t('winnersCount', { count: tier.winnerCount })}</p>
                      </div>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        <aside className="space-y-4">
          <Card className="space-y-4 p-5">
            <h2 className="inline-flex items-center gap-2 font-display text-base font-semibold">
              <ShieldCheck aria-hidden="true" className="size-5 text-success" />
              {t('fairness.title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('fairness.description')}</p>
            <dl className="space-y-3">
              <Fingerprint label={t('fairness.commitment')} value={draw.seedCommitmentHash} />
              <Fingerprint label={t('fairness.entryList')} value={draw.entryListHash} />
              {draw.entropyAnnounced ? (
                <div className="space-y-1">
                  <dt className="text-xs text-muted-foreground">{t('fairness.entropy')}</dt>
                  <dd className="text-sm text-foreground">{draw.entropyAnnounced}</dd>
                </div>
              ) : null}
            </dl>
            <p className="text-sm text-muted-foreground">{t('entries', { count: draw.entryCount })}</p>
            {draw.status === 'completed' ? (
              <Button asChild fullWidth leadingIcon={<ShieldCheck />}>
                <Link href={drawVerifyPath(draw.id) as Route}>{t('fairness.verify')}</Link>
              </Button>
            ) : null}
          </Card>
        </aside>
      </PublicPageBody>
    </>
  );
}
