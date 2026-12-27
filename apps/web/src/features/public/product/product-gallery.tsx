'use client';

import { cn } from '@/lib/cn';
import { Button } from '@pravah/ui-web/components/button';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { m } from 'motion/react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useState, type KeyboardEvent } from 'react';
import { BLUR_DATA_URL, PublicImage } from '../components/public-image';
import { type ImageView } from '../model/types';
import { SharedLayoutScope, productLayoutId } from '../storefront/showcase-products';

/**
 * The product page gallery: a large image (morphing from the storefront card) with blur
 * placeholders, thumbnails, previous/next buttons and arrow keys.
 */
export function ProductGallery({ productId, name, images }: { readonly productId: string; readonly name: string; readonly images: readonly ImageView[] }) {
  const t = useTranslations('public.product.gallery');
  const [index, setIndex] = useState(0);
  const total = images.length;
  const current = images[index] ?? null;
  const go = (next: number) => setIndex(((next % total) + total) % total);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (total < 2) return;
    if (event.key === 'ArrowRight') go(index + 1);
    else if (event.key === 'ArrowLeft') go(index - 1);
  };
  return (
    <SharedLayoutScope>
      <section aria-label={t('label')} className="space-y-3">
        <m.div layoutId={productLayoutId(productId)} layout="position" className="relative">
          <div
            role="group"
            aria-roledescription="carousel"
            aria-label={total > 1 ? t('image', { index: index + 1, total }) : name}
            tabIndex={total > 1 ? 0 : -1}
            onKeyDown={onKeyDown}
            className="relative aspect-square w-full overflow-hidden rounded-2xl border border-border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PublicImage image={current} name={name} sizes="(min-width: 1024px) 50vw, 100vw" eager />
          </div>
          {total > 1 ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t('previous')}
                onClick={() => go(index - 1)}
                className="absolute top-1/2 left-3 -translate-y-1/2 rounded-full shadow-md"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={t('next')}
                onClick={() => go(index + 1)}
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full shadow-md"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          ) : null}
        </m.div>
        {total > 1 ? (
          <ul className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {images.map((image, position) => (
              <li key={image.src} className="shrink-0">
                <button
                  type="button"
                  aria-label={t('image', { index: position + 1, total })}
                  aria-current={position === index ? 'true' : undefined}
                  onClick={() => setIndex(position)}
                  className={cn(
                    'relative block size-16 overflow-hidden rounded-lg border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-20',
                    position === index ? 'border-primary' : 'border-transparent opacity-80 hover:opacity-100',
                  )}
                >
                  <Image src={image.src} alt="" fill sizes="80px" placeholder="blur" blurDataURL={BLUR_DATA_URL} className="object-cover" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </SharedLayoutScope>
  );
}
