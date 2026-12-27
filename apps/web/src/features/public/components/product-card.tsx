import { MoneyText } from '@/components/money-text';
import { cn } from '@/lib/cn';
import { Badge } from '@pravah/ui-web/components/badge';
import { Card } from '@pravah/ui-web/components/card';
import type { Route } from 'next';
import Link from 'next/link';
import { Money } from '@pravah/kernel';
import { useLocale, useTranslations } from 'next-intl';
import { percentOff } from '../model/pricing-math';
import { type ProductCardView } from '../model/types';
import { PublicImage } from './public-image';
import { RatingSummary } from './rating-summary';

export const PRODUCT_CARD_SIZES = '(min-width: 1280px) 280px, (min-width: 640px) 33vw, 50vw';

/** Price with the MRP struck through and the saving, as every product card and page shows it. */
export function PriceTag({
  price,
  mrp,
  size = 'md',
}: {
  readonly price: ProductCardView['price'];
  readonly mrp: ProductCardView['mrp'];
  readonly size?: 'md' | 'lg';
}) {
  const t = useTranslations('public.product');
  const locale = useLocale();
  const saving = percentOff(price, mrp);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <MoneyText
        value={price}
        trimZeroFraction
        className={cn('font-semibold text-foreground', size === 'lg' ? 'font-display text-3xl' : 'text-base')}
      />
      {saving !== null && mrp ? (
        <>
          <span className="sr-only">{t('mrp', { mrp: Money.fromJSON(mrp).format({ locale, trimZeroFraction: true }) })}</span>
          <span aria-hidden="true" className="text-sm text-muted-foreground line-through">
            <MoneyText value={mrp} trimZeroFraction />
          </span>
          <span className="text-sm font-semibold text-success">{t('percentOff', { percent: saving })}</span>
        </>
      ) : null}
    </span>
  );
}

/** One showcased product: image, name, price and rating; the card links to the product page. */
export function ProductCard({ product, className }: { readonly product: ProductCardView; readonly className?: string }) {
  const t = useTranslations('public.product');
  return (
    <Card hoverLift className={cn('group relative flex h-full flex-col overflow-hidden', className)}>
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
        <PublicImage
          image={product.image}
          name={product.name}
          sizes={PRODUCT_CARD_SIZES}
          className="transition-transform duration-slow ease-emphasized motion-safe:group-hover:scale-[1.03]"
        />
        {product.productType === 'service' ? (
          <Badge variant="secondary" size="sm" className="absolute top-2 left-2">
            {t('service')}
          </Badge>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <h3 className="line-clamp-2 text-sm leading-snug font-medium text-foreground sm:text-base">
          <Link
            href={product.href as Route}
            className="rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring"
          >
            {product.name}
          </Link>
        </h3>
        <div className="mt-auto space-y-1 pt-1">
          <PriceTag price={product.price} mrp={product.mrp} />
          {product.rating.count > 0 ? <RatingSummary rating={product.rating} /> : null}
        </div>
      </div>
    </Card>
  );
}
