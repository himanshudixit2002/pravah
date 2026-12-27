import { Skeleton } from '@pravah/ui-web/components/skeleton';
import { MapPin, Users } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { OpenNowBadge, VerifiedBadge } from '../components/business-badges';
import { PageSection } from '../components/page-section';
import { PublicImage } from '../components/public-image';
import { RatingSummary } from '../components/rating-summary';
import { ShareButton } from '../components/share-button';
import { loadFollowState } from '../data/personal';
import { type Loaded } from '../model/loaded';
import { localized } from '../model/localized';
import { businessPath } from '../model/paths';
import { type ReviewsView, type Weekday } from '../model/types';
import { ContactButtons } from './contact-buttons';
import { FollowButton } from './follow-button';
import { HoursCard, LocationCard } from './location-hours';
import { ReviewsSection } from './reviews-section';
import { type StorefrontPageModel } from './storefront-model';
import { AnnouncementsFeed, Gallery, OffersSection, OrderingCard, ProductsSection } from './storefront-sections';
import { StorefrontTheme } from './storefront-theme';

async function FollowSlot({ organizationId, slug }: { readonly organizationId: string; readonly slug: string }) {
  const state = await loadFollowState(slug);
  const following = state === null ? null : state.status === 'ready' ? state.value : false;
  return <FollowButton organizationId={organizationId} slug={slug} following={following} />;
}

async function StorefrontHero({ model }: { readonly model: StorefrontPageModel }) {
  const [t, tCommon, locale] = await Promise.all([
    getTranslations('public.storefront'),
    getTranslations('public.common'),
    getLocale(),
  ]);
  const place = [model.categoryName ? localized(model.categoryName, locale) : null, model.city].filter(Boolean).join(' · ');
  const primaryLocation = model.locations.find((location) => location.isPrimary) ?? model.locations[0] ?? null;
  return (
    <header className="relative isolate">
      <div className="relative h-44 w-full overflow-hidden bg-[linear-gradient(135deg,var(--storefront-hero-from),var(--storefront-hero-to))] sm:h-64 lg:h-80">
        <PublicImage image={model.cover} name={model.name} sizes="100vw" eager className="opacity-95" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-background via-background/10 to-transparent" />
      </div>
      <div className="mx-auto -mt-16 flex w-full max-w-screen-xl flex-col gap-5 px-4 sm:-mt-20 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-4">
            <div className="relative size-24 shrink-0 overflow-hidden rounded-2xl border-4 border-background bg-card shadow-lg sm:size-32">
              <PublicImage image={model.logo} name={model.name} sizes="128px" eager rounded="rounded-xl" />
            </div>
            <div className="min-w-0 space-y-1 pb-1">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">{model.name}</h1>
              {place ? (
                <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPin aria-hidden="true" className="size-4" />
                  {place}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Suspense fallback={<Skeleton className="h-10 w-28 rounded-md" />}>
              <FollowSlot organizationId={model.id} slug={model.slug} />
            </Suspense>
            <ShareButton payload={{ title: model.name, text: t('shareText', { name: model.name }), path: businessPath(model.slug) }} />
          </div>
        </div>
        {model.tagline ? <p className="max-w-3xl text-base text-pretty text-muted-foreground sm:text-lg">{model.tagline}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          {model.isVerified ? <VerifiedBadge size="md" /> : null}
          {model.isOpenNow !== null ? <OpenNowBadge open={model.isOpenNow} size="md" /> : null}
          {model.rating ? <RatingSummary rating={model.rating} size="md" /> : null}
          {model.followerCount !== null && model.followerCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
              <Users aria-hidden="true" className="size-4" />
              {tCommon('followers', { count: model.followerCount })}
            </span>
          ) : null}
        </div>
        <ContactButtons name={model.name} contact={model.contact} primaryLocation={primaryLocation} />
      </div>
    </header>
  );
}

/**
 * `/b/[slug]`: the public storefront (SPEC: hero, story, showcased products, live offers, reviews,
 * location, contact, follow and share, open-now and verified badges, announcements), in the
 * business's theme preset.
 */
export async function StorefrontView({
  model,
  reviews,
  signedIn,
  today,
  todayIso,
}: {
  readonly model: StorefrontPageModel;
  readonly reviews: Loaded<ReviewsView>;
  readonly signedIn: boolean;
  readonly today: Weekday;
  readonly todayIso: string;
}) {
  const t = await getTranslations('public.storefront');
  const showcase = model.showcase;
  const primaryLocation = model.locations.find((location) => location.isPrimary) ?? model.locations[0] ?? null;
  const path = businessPath(model.slug);
  return (
    <StorefrontTheme preset={model.themePreset}>
      <StorefrontHero model={model} />
      <div className="mx-auto grid w-full max-w-screen-xl gap-12 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_20rem] lg:gap-10">
        <div className="min-w-0 space-y-14">
          {model.story ? (
            <PageSection id="story" title={t('sections.story')}>
              <p className="max-w-3xl text-base leading-relaxed whitespace-pre-line text-foreground/90">{model.story}</p>
            </PageSection>
          ) : null}
          {showcase.status === 'ready' && showcase.value.gallery.length > 0 ? (
            <PageSection id="gallery" title={t('sections.gallery')}>
              <Gallery images={showcase.value.gallery} name={model.name} />
            </PageSection>
          ) : null}
          <PageSection id="offers" title={t('sections.offers')}>
            <OffersSection showcase={showcase} slug={model.slug} />
          </PageSection>
          <PageSection id="products" title={t('sections.products')}>
            <ProductsSection showcase={showcase} />
          </PageSection>
          <PageSection id="reviews" title={t('sections.reviews')}>
            <ReviewsSection
              reviews={reviews}
              organizationId={model.id}
              slug={model.slug}
              businessName={model.name}
              subjectName={model.name}
              returnPath={`${path}#reviews`}
              signedIn={signedIn}
            />
          </PageSection>
          {showcase.status === 'ready' ? (
            <PageSection id="announcements" title={t('sections.announcements')}>
              <AnnouncementsFeed announcements={showcase.value.announcements} />
            </PageSection>
          ) : null}
        </div>
        <aside aria-label={t('sections.location')} className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <OrderingCard mode={model.orderingMode} delivery={showcase.status === 'ready' ? showcase.value.delivery : null} />
          <LocationCard name={model.name} location={primaryLocation} />
          <HoursCard hours={model.hours} holidays={model.holidays} today={today} todayIso={todayIso} timeZone={model.timezone} />
          {model.locations.length > 1 ? (
            <p className="text-sm text-muted-foreground">{t('locations', { count: model.locations.length })}</p>
          ) : null}
        </aside>
      </div>
    </StorefrontTheme>
  );
}
