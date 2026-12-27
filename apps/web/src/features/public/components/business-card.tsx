import { cn } from '@/lib/cn';
import { Card } from '@pravah/ui-web/components/card';
import { MapPin } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { distanceParts, localized } from '../model/localized';
import { type BusinessCardView } from '../model/types';
import { OffersBadge, OpenNowBadge, VerifiedBadge } from './business-badges';
import { PublicImage } from './public-image';
import { RatingSummary } from './rating-summary';

/** Card widths in grids: four columns on desktop, two on tablets, one (or a rail) on phones. */
export const BUSINESS_CARD_SIZES = '(min-width: 1280px) 300px, (min-width: 640px) 45vw, 85vw';

/**
 * One business in a grid, rail or search result: cover, logo, name, category and city, rating and
 * status chips. The whole card is one link; it works in Server and Client Components alike.
 */
export function BusinessCard({ business, className }: { readonly business: BusinessCardView; readonly className?: string }) {
  const t = useTranslations('public.common');
  const locale = useLocale();
  const category = business.categoryName ? localized(business.categoryName, locale) : null;
  const distance = business.distanceKm === null ? null : distanceParts(business.distanceKm);
  const place = [category, business.city].filter(Boolean).join(' · ');
  return (
    <Card hoverLift className={cn('group relative flex h-full flex-col overflow-hidden', className)}>
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted">
        <PublicImage
          image={business.cover}
          name={business.name}
          sizes={BUSINESS_CARD_SIZES}
          className="transition-transform duration-slow ease-emphasized motion-safe:group-hover:scale-[1.03]"
        />
        {business.isFeatured ? (
          <span className="absolute top-3 left-3 rounded-full bg-background/90 px-2.5 py-0.5 text-2xs font-semibold tracking-wide text-foreground uppercase shadow-sm backdrop-blur">
            {t('featured')}
          </span>
        ) : null}
      </div>
      <div className="relative flex flex-1 flex-col gap-2 p-4 pt-8">
        <div className="absolute -top-7 left-4 size-14 overflow-hidden rounded-xl border-2 border-card bg-card shadow-md">
          <PublicImage image={business.logo} name={business.name} sizes="56px" rounded="rounded-[10px]" />
        </div>
        <h3 className="font-display text-base leading-snug font-semibold text-foreground">
          <Link
            href={business.href as Route}
            className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
          >
            {business.name}
          </Link>
        </h3>
        {place ? <p className="text-sm text-muted-foreground">{place}</p> : null}
        {business.tagline ? <p className="line-clamp-2 text-sm text-muted-foreground">{business.tagline}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
          <RatingSummary rating={business.rating} />
          {distance ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin aria-hidden="true" className="size-3.5" />
              {distance.unit === 'm'
                ? t('distanceM', { distance: distance.value })
                : t('distanceKm', { distance: distance.value })}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {business.isVerified ? <VerifiedBadge /> : null}
          <OpenNowBadge open={business.isOpenNow} />
          {business.hasLiveOffers ? <OffersBadge /> : null}
        </div>
      </div>
    </Card>
  );
}
