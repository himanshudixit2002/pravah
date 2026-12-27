import { formatDate } from '@/i18n/format';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Card } from '@pravah/ui-web/components/card';
import { BadgeCheck, MessageSquareReply, ThumbsUp } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { signInPathFor } from '@/lib/routing/redirect';
import { NotConnectedState } from '../components/not-connected-state';
import { PublicImage } from '../components/public-image';
import { RatingSummary } from '../components/rating-summary';
import { type Loaded } from '../model/loaded';
import { histogramPercents, ratingLabel } from '../model/pricing-math';
import { type ReviewView, type ReviewsView } from '../model/types';
import { WriteReviewDialog } from './write-review-dialog';

async function ReviewItem({ review, businessName }: { readonly review: ReviewView; readonly businessName: string }) {
  const [t, tCommon, locale] = await Promise.all([
    getTranslations('public.storefront.reviews'),
    getTranslations('public.common'),
    getLocale(),
  ]);
  return (
    <li>
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{review.authorName ?? tCommon('unknownAuthor')}</span>
            {review.verifiedPurchase ? (
              <Badge variant="success" size="sm">
                <BadgeCheck aria-hidden="true" />
                {tCommon('verifiedPurchase')}
              </Badge>
            ) : null}
          </div>
          <span className="text-xs text-muted-foreground">
            <time dateTime={review.postedAt}>{formatDate(review.postedAt, { locale })}</time>
            {review.editedAt ? ` · ${t('edited')}` : ''}
          </span>
        </div>
        <RatingSummary rating={{ average: review.rating, count: 1 }} showCount={false} />
        {review.title ? <h4 className="font-semibold text-foreground">{review.title}</h4> : null}
        {review.body ? <p className="text-sm whitespace-pre-line text-foreground/90">{review.body}</p> : null}
        {review.photos.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {review.photos.map((photo, index) => (
              <li key={photo.src} className="relative size-20 overflow-hidden rounded-lg bg-muted">
                <PublicImage image={{ ...photo, alt: t('photo', { index: index + 1 }) }} name={businessName} sizes="80px" />
              </li>
            ))}
          </ul>
        ) : null}
        {review.reply ? (
          <div className="rounded-lg border-l-4 border-primary bg-muted/60 p-3 text-sm">
            <p className="mb-1 inline-flex items-center gap-1.5 font-semibold text-foreground">
              <MessageSquareReply aria-hidden="true" className="size-4" />
              {t('reply', { name: businessName })}
            </p>
            <p className="whitespace-pre-line text-foreground/90">{review.reply.body}</p>
          </div>
        ) : null}
        {review.helpfulCount > 0 ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ThumbsUp aria-hidden="true" className="size-3.5" />
            {t('helpful', { count: review.helpfulCount })}
          </p>
        ) : null}
      </Card>
    </li>
  );
}

/**
 * Reviews of a business or product: the aggregate with a star histogram, the latest reviews
 * (masked authors, verified-purchase badges, business replies) and the write-a-review entry.
 */
export async function ReviewsSection({
  reviews,
  organizationId,
  productId = null,
  slug,
  businessName,
  subjectName,
  returnPath,
  signedIn,
}: {
  readonly reviews: Loaded<ReviewsView>;
  readonly organizationId: string;
  readonly productId?: string | null;
  readonly slug: string;
  readonly businessName: string;
  readonly subjectName: string;
  readonly returnPath: string;
  readonly signedIn: boolean;
}) {
  const [t, tSections] = await Promise.all([
    getTranslations('public.storefront.reviews'),
    getTranslations('public.storefront'),
  ]);
  const writeEntry = signedIn ? (
    <WriteReviewDialog organizationId={organizationId} productId={productId} slug={slug} subjectName={subjectName} returnPath={returnPath} />
  ) : (
    <Button asChild variant="outline">
      <Link href={signInPathFor(returnPath) as Route}>{t('signIn')}</Link>
    </Button>
  );
  if (reviews.status === 'not-connected') {
    return <NotConnectedState section={tSections('sections.reviews')} size="sm" />;
  }
  const { rating, histogram, page } = reviews.value;
  const label = ratingLabel(rating.average, rating.count);
  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_1fr]">
      <div className="space-y-4">
        {label ? (
          <div className="space-y-1">
            <p className="font-display text-5xl font-extrabold text-foreground">{label}</p>
            <RatingSummary rating={rating} showCount={false} size="md" />
            <p className="text-sm text-muted-foreground">{t('basedOn', { count: rating.count })}</p>
          </div>
        ) : null}
        {rating.count > 0 ? (
          <ul className="space-y-1.5">
            {histogramPercents(histogram).map((row) => (
              <li key={row.stars} className="flex items-center gap-2 text-xs">
                <span className="w-12 shrink-0 text-muted-foreground">{t('stars', { stars: row.stars })}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${row.percent}%` }} />
                </span>
                <span className="w-9 shrink-0 text-right tabular-nums text-muted-foreground">{row.percent}%</span>
              </li>
            ))}
          </ul>
        ) : null}
        {writeEntry}
      </div>
      {page.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tSections('empty.reviews')}</p>
      ) : (
        <ul className="space-y-4">
          {page.items.map((review) => (
            <ReviewItem key={review.id} review={review} businessName={businessName} />
          ))}
        </ul>
      )}
    </div>
  );
}
