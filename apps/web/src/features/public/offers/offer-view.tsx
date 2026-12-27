import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { CheckCircle2, Gift, ReceiptText, Store } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Countdown } from '../components/countdown';
import { NotConnectedState } from '../components/not-connected-state';
import { PublicPageBody, PublicPageHeader } from '../components/public-page-header';
import { ShareButton } from '../components/share-button';
import { type Loaded } from '../model/loaded';
import { businessPath, offerPath, PUBLIC_PATHS } from '../model/paths';
import { type OfferTiming } from '../model/offer-timing';
import { type OfferPageView, type OfferRuleLine, type OfferTermsView, type ThemePreset } from '../model/types';
import { StorefrontTheme } from '../storefront/storefront-theme';

function claimPath(slug: string): string {
  return `${PUBLIC_PATHS.claim}?${new URLSearchParams({ method: 'invoice', business: slug }).toString()}`;
}

function RuleList({ lines }: { readonly lines: readonly OfferRuleLine[] }) {
  return (
    <ul className="space-y-2">
      {lines.map((line, index) => (
        <li key={`${line.key}-${index}`} className="flex items-start gap-2 text-sm text-foreground/90">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          <span>{line.text}</span>
        </li>
      ))}
    </ul>
  );
}

async function TermsSection({ terms }: { readonly terms: Loaded<OfferTermsView | null> }) {
  const t = await getTranslations('public.offer');
  if (terms.status === 'not-connected') return <NotConnectedState section={t('rulesSection')} size="sm" />;
  if (!terms.value) return null;
  const { rules, eligibility, noPurchaseNecessary } = terms.value;
  return (
    <div className="space-y-8">
      {rules.length > 0 ? (
        <section aria-labelledby="offer-rules" className="space-y-3">
          <h2 id="offer-rules" className="font-display text-xl font-semibold">
            {t('rules')}
          </h2>
          <RuleList lines={rules} />
        </section>
      ) : null}
      {eligibility.length > 0 || noPurchaseNecessary ? (
        <section aria-labelledby="offer-eligibility" className="space-y-3">
          <h2 id="offer-eligibility" className="font-display text-xl font-semibold">
            {t('eligibility')}
          </h2>
          <RuleList lines={eligibility} />
          {noPurchaseNecessary ? <p className="text-sm font-medium text-foreground">{t('noPurchaseNecessary')}</p> : null}
        </section>
      ) : null}
      {terms.value.terms ? (
        <section aria-labelledby="offer-terms" className="space-y-3">
          <h2 id="offer-terms" className="font-display text-xl font-semibold">
            {t('terms')}
          </h2>
          <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">{terms.value.terms}</p>
        </section>
      ) : null}
    </div>
  );
}

/**
 * `/b/[slug]/offers/[campaignId]`: a campaign explained (rules in plain language, eligibility,
 * terms), with a countdown and the claim call to action, in the business's theme.
 */
export async function OfferView({
  page,
  terms,
  timing,
  themePreset,
}: {
  readonly page: OfferPageView;
  readonly terms: Loaded<OfferTermsView | null>;
  readonly timing: OfferTiming;
  readonly themePreset: ThemePreset;
}) {
  const [t, tCommon] = await Promise.all([getTranslations('public.offer'), getTranslations('public.common')]);
  const { offer, business } = page;
  return (
    <StorefrontTheme preset={themePreset}>
      <PublicPageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <Gift aria-hidden="true" className="size-4" />
            {t('by', { business: business.name })}
          </span>
        }
        title={offer.title}
        description={offer.summary ?? undefined}
        breadcrumbs={[
          { label: tCommon('home'), href: PUBLIC_PATHS.home },
          { label: business.name, href: businessPath(business.slug) },
          { label: offer.title },
        ]}
        actions={<ShareButton payload={{ title: offer.title, text: t('by', { business: business.name }), path: offerPath(business.slug, offer.campaignId) }} />}
      />
      <PublicPageBody className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <TermsSection terms={terms} />
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="space-y-4 p-6">
            {timing === 'ended' ? (
              <Badge variant="secondary">{t('ended')}</Badge>
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">{timing === 'upcoming' ? t('startsIn') : t('endsIn')}</p>
                {timing === 'upcoming' ? (
                  <Countdown target={offer.startsAt} variant="boxes" />
                ) : offer.endsAt ? (
                  <Countdown target={offer.endsAt} variant="boxes" />
                ) : (
                  <p className="text-sm text-foreground">{t('noEnd')}</p>
                )}
              </div>
            )}
            {timing !== 'ended' ? (
              <>
                <p className="text-sm text-muted-foreground">{t('claimHint')}</p>
                <Button asChild size="lg" fullWidth leadingIcon={<ReceiptText />}>
                  <Link href={claimPath(business.slug) as Route}>{t('claim')}</Link>
                </Button>
              </>
            ) : null}
            <Button asChild variant="outline" fullWidth leadingIcon={<Store />}>
              <Link href={businessPath(business.slug) as Route}>{t('visitStore', { business: business.name })}</Link>
            </Button>
          </Card>
        </aside>
      </PublicPageBody>
    </StorefrontTheme>
  );
}
