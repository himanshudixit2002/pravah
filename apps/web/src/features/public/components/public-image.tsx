import { cn } from '@/lib/cn';
import Image from 'next/image';
import { type ImageView } from '../model/types';

/**
 * A soft, theme-neutral gradient used as the blur placeholder of remote images: it reads as a
 * shimmer on both themes (translucent stone over the card background) and costs ~200 bytes.
 */
export const BLUR_DATA_URL = `data:image/svg+xml;base64,${btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 5"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#78716c" stop-opacity=".22"/><stop offset="1" stop-color="#78716c" stop-opacity=".08"/></linearGradient></defs><rect width="8" height="5" fill="url(#g)"/></svg>',
)}`;

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}` : (words[0]?.slice(0, 2) ?? '');
  return letters.toUpperCase();
}

export interface PublicImageProps {
  readonly image: ImageView | null;
  /** Used for the fallback monogram when there is no image. */
  readonly name: string;
  /** `sizes` for responsive loading, e.g. `(min-width: 1024px) 25vw, 50vw`. */
  readonly sizes: string;
  readonly className?: string;
  /** Above-the-fold images (storefront hero, product gallery) load eagerly with high priority. */
  readonly eager?: boolean;
  readonly rounded?: string;
}

/**
 * Fills its positioned parent (`relative` + an aspect ratio) with a public image, blur placeholder
 * first; without an image it shows the business's monogram on a brand gradient.
 */
export function PublicImage({
  image,
  name,
  sizes,
  className,
  eager = false,
  rounded = 'rounded-none',
}: PublicImageProps) {
  if (!image) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'absolute inset-0 flex items-center justify-center bg-gradient-to-br from-primary/15 via-muted to-accent/20 font-display text-2xl font-bold text-primary/70',
          rounded,
          className,
        )}
      >
        {initialsOf(name)}
      </div>
    );
  }
  return (
    <Image
      src={image.src}
      alt={image.alt}
      fill
      sizes={sizes}
      placeholder="blur"
      blurDataURL={BLUR_DATA_URL}
      {...(eager ? { loading: 'eager' as const, fetchPriority: 'high' as const } : {})}
      className={cn('object-cover', rounded, className)}
    />
  );
}
