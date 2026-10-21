import { forwardRef, type HTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { Skeleton } from './skeleton';

export interface QrCodeImageProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** A data URL (or any image URL). Generation stays in the app so this package carries no QR dependency. */
  src: string | null | undefined;
  /** Accessible description of what the code encodes, e.g. "Voucher code PRV-1234". */
  alt: string;
  size?: number | undefined;
  /** Caption below the code, typically the human-readable code. */
  caption?: string | undefined;
  /** Shows a skeleton while the data URL is being generated. */
  loading?: boolean | undefined;
}

/** Frames a QR image on a white quiet zone so scanners read it in dark mode too. */
export const QrCodeImage = forwardRef<HTMLDivElement, QrCodeImageProps>(
  ({ src, alt, size = 160, caption, loading, className, ...props }, ref) => (
    <div ref={ref} className={cn('inline-flex flex-col items-center gap-2', className)} {...props}>
      <div
        className="bg-stone-0 ring-border flex items-center justify-center rounded-lg p-3 shadow-xs ring-1"
        style={{ width: size + 24, height: size + 24 }}
      >
        {loading || !src ? (
          <Skeleton className="size-full rounded-sm" />
        ) : (
          <img
            src={src}
            alt={alt}
            width={size}
            height={size}
            className="size-full [image-rendering:pixelated]"
          />
        )}
      </div>
      {caption ? (
        <span className="text-muted-foreground font-mono text-xs tracking-wider">{caption}</span>
      ) : null}
    </div>
  ),
);
QrCodeImage.displayName = 'QrCodeImage';
