import { cn } from '@/lib/cn';
import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ratingLabel } from '../model/pricing-math';
import { type RatingView } from '../model/types';

const STARS = [0, 1, 2, 3, 4] as const;

/**
 * Read-only stars with a partial fill for averages, plus "4.3 (128)". Renders on the server (no
 * JavaScript); screen readers get one sentence instead of five icons.
 */
export function RatingSummary({
  rating,
  size = 'sm',
  showCount = true,
  className,
}: {
  readonly rating: RatingView;
  readonly size?: 'sm' | 'md';
  readonly showCount?: boolean;
  readonly className?: string;
}) {
  const t = useTranslations('public.common');
  const label = ratingLabel(rating.average, rating.count);
  if (!label) {
    return <span className={cn('text-xs text-muted-foreground', className)}>{t('noRatings')}</span>;
  }
  const percent = `${Math.min(100, Math.max(0, (rating.average / 5) * 100))}%`;
  const icon = size === 'md' ? 'size-5' : 'size-3.5';
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className="sr-only">{t('ratingLabel', { rating: label, count: rating.count })}</span>
      <span aria-hidden="true" className="relative inline-flex">
        <span className="flex text-muted-foreground/40">
          {STARS.map((index) => (
            <Star key={index} className={cn(icon, 'fill-current')} />
          ))}
        </span>
        <span className="absolute inset-y-0 left-0 flex overflow-hidden text-accent" style={{ width: percent }}>
          {STARS.map((index) => (
            <Star key={index} className={cn(icon, 'shrink-0 fill-current')} />
          ))}
        </span>
      </span>
      <span aria-hidden="true" className="text-xs font-medium text-foreground tabular-nums">
        {showCount ? t('ratingShort', { rating: label, count: rating.count }) : label}
      </span>
    </span>
  );
}
