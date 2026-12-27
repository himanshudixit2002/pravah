import { formatDate } from '@/i18n/format';
import { Money, type MoneyJson } from '@pravah/kernel';
import { Card } from '@pravah/ui-web/components/card';
import { Bike, Clock, ShoppingBag, Store } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { NotConnectedState } from '../components/not-connected-state';
import { CardRail, CardRailItem } from '../components/page-section';
import { OfferCard } from '../components/offer-card';
import { PublicImage } from '../components/public-image';
import { type Loaded } from '../model/loaded';
import { businessWinnersPath } from '../model/paths';
import { type AnnouncementView, type DeliveryView, type ImageView, type OrderingMode, type StorefrontView } from '../model/types';
import { ShowcaseProducts } from './showcase-products';

/** Showcased products (SPEC "Showcase and storefront"), morphing into the product page on open. */
export async function ProductsSection({ showcase }: { readonly showcase: Loaded<StorefrontView> }) {
  const t = await getTranslations('public.storefront');
  if (showcase.status === 'not-connected') return <NotConnectedState section={t('sections.products')} size="sm" />;
  if (showcase.value.products.length === 0) return <p className="text-sm text-muted-foreground">{t('empty.products')}</p>;
  return <ShowcaseProducts products={showcase.value.products} />;
}

export async function OffersSection({ showcase, slug }: { readonly showcase: Loaded<StorefrontView>; readonly slug: string }) {
  const t = await getTranslations('public.storefront');
  if (showcase.status === 'not-connected') return <NotConnectedState section={t('sections.offers')} size="sm" />;
  const { offers } = showcase.value;
  return (
    <div className="space-y-4">
      {offers.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty.offers')}</p>
      ) : (
        <CardRail className="lg:grid-cols-2 xl:grid-cols-2">
          {offers.map((offer) => (
            <CardRailItem key={offer.campaignId}>
              <OfferCard offer={offer} showBusiness={false} />
            </CardRailItem>
          ))}
        </CardRail>
      )}
      <Link
        href={businessWinnersPath(slug) as Route}
        className="inline-flex rounded-sm text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('seeWinners')}
      </Link>
    </div>
  );
}

export function Gallery({ images, name }: { readonly images: readonly ImageView[]; readonly name: string }) {
  if (images.length === 0) return null;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {images.map((image, index) => (
        <li key={image.src} className={index === 0 ? 'relative col-span-2 row-span-2 aspect-square overflow-hidden rounded-xl bg-muted sm:aspect-auto' : 'relative aspect-square overflow-hidden rounded-xl bg-muted'}>
          <PublicImage image={image} name={name} sizes={index === 0 ? '(min-width: 640px) 66vw, 100vw' : '(min-width: 640px) 33vw, 50vw'} />
        </li>
      ))}
    </ul>
  );
}

export async function AnnouncementsFeed({ announcements }: { readonly announcements: readonly AnnouncementView[] }) {
  const [t, locale] = await Promise.all([getTranslations('public.storefront'), getLocale()]);
  if (announcements.length === 0) return <p className="text-sm text-muted-foreground">{t('empty.announcements')}</p>;
  return (
    <ol className="space-y-4">
      {announcements.map((announcement) => (
        <li key={announcement.id}>
          <Card className="space-y-2 p-5">
            <time dateTime={announcement.publishedAt} className="text-xs text-muted-foreground">
              {formatDate(announcement.publishedAt, { locale })}
            </time>
            <h3 className="font-display text-base font-semibold text-foreground">{announcement.title}</h3>
            <p className="text-sm whitespace-pre-line text-foreground/90">{announcement.body}</p>
            {announcement.media.length > 0 ? (
              <ul className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                {announcement.media.map((image) => (
                  <li key={image.src} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
                    <PublicImage image={image} name={announcement.title} sizes="(min-width: 640px) 25vw, 50vw" />
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </li>
      ))}
    </ol>
  );
}

/** How the business takes orders (SPEC: enquiry only, pay at the store or on delivery, or online). */
export async function OrderingCard({ mode, delivery }: { readonly mode: OrderingMode; readonly delivery: DeliveryView | null }) {
  const [t, locale] = await Promise.all([getTranslations('public.storefront'), getLocale()]);
  const money = (value: MoneyJson) => Money.fromJSON(value).format({ locale, trimZeroFraction: true });
  const Icon = mode === 'enquiry' ? Store : ShoppingBag;
  return (
    <Card className="space-y-3 p-5 text-sm">
      <p className="inline-flex items-center gap-2 font-semibold text-foreground">
        <Icon aria-hidden="true" className="size-4 text-primary" />
        {t(`orderingModes.${mode}`)}
      </p>
      {delivery ? (
        <ul className="space-y-1.5 text-muted-foreground">
          {delivery.pickup ? <li>{t('delivery.pickup')}</li> : null}
          {delivery.homeDelivery ? (
            <li className="inline-flex items-center gap-1.5">
              <Bike aria-hidden="true" className="size-4" />
              {t('delivery.homeDelivery')}
            </li>
          ) : null}
          {delivery.homeDelivery && BigInt(delivery.deliveryFee.amount) > 0n ? (
            <li>{t('delivery.fee', { fee: money(delivery.deliveryFee) })}</li>
          ) : null}
          {delivery.freeDeliveryAbove ? (
            <li>{t('delivery.freeAbove', { amount: money(delivery.freeDeliveryAbove) })}</li>
          ) : null}
          {BigInt(delivery.minimumOrder.amount) > 0n ? (
            <li>{t('delivery.minimum', { amount: money(delivery.minimumOrder) })}</li>
          ) : null}
          {delivery.estimatedMinutes ? (
            <li className="inline-flex items-center gap-1.5">
              <Clock aria-hidden="true" className="size-4" />
              {t('delivery.eta', { minutes: delivery.estimatedMinutes })}
            </li>
          ) : null}
        </ul>
      ) : null}
    </Card>
  );
}
