import { Button, ProgressBar, Rating, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type RatingAggregate, type ReviewSubjectType } from '../data/reviews';
import { ComingSoonNotice } from '../shared/components/Section';
import { formatRating } from '../shared/format';
import { ReviewCard } from './ReviewCard';
import { useRatingAggregate, useSubjectReviews, useVoteHelpful } from './use-reviews';

const PREVIEW_COUNT = 3;

/** The 5-to-1 star bars of an aggregate. */
export function RatingHistogram({ aggregate }: { readonly aggregate: RatingAggregate }) {
  const { t } = useTranslation();
  return (
    <View className="gap-1.5">
      {[5, 4, 3, 2, 1].map((stars) => {
        const count = aggregate.histogram[stars - 1] ?? 0;
        return (
          <View key={stars} className="flex-row items-center gap-2">
            <Text variant="caption" tone="muted" style={{ width: 24 }}>
              {`${stars}★`}
            </Text>
            <View className="flex-1">
              <ProgressBar
                value={aggregate.count === 0 ? 0 : count / aggregate.count}
                height={6}
                tone="accent"
                accessibilityLabel={t('public.reviews.histogramRow', { stars, n: count })}
              />
            </View>
            <Text variant="caption" tone="muted" style={{ width: 32 }} align="right">
              {String(count)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export interface ReviewsSummaryProps {
  readonly subjectType: ReviewSubjectType;
  readonly subjectId: string;
  /** Null when there is no full list for this subject. */
  readonly onSeeAll: (() => void) | null;
  /** Null for visitors: writing a review needs an account. */
  readonly onWrite: (() => void) | null;
}

/** Rating, star histogram, the latest reviews and the way to write one (storefront, product). */
export function ReviewsSummary({ subjectType, subjectId, onSeeAll, onWrite }: ReviewsSummaryProps) {
  const { t } = useTranslation();
  const aggregate = useRatingAggregate(subjectType, subjectId);
  const reviews = useSubjectReviews(subjectType, subjectId, 'recent');
  const vote = useVoteHelpful();
  if (!aggregate.available) return <ComingSoonNotice description={t('customer.unavailable.reviews')} />;
  const data = aggregate.query.data;
  const latest = (reviews.query.data?.pages[0]?.items ?? []).slice(0, PREVIEW_COUNT);
  return (
    <View className="gap-4" testID="reviews-summary">
      {data !== undefined && data.count > 0 && data.average !== null ? (
        <View className="flex-row items-center gap-5">
          <View className="items-center gap-1">
            <Text variant="display">{formatRating(data.average)}</Text>
            <Rating value={data.average} size={14} allowHalf accessibilityLabel={t('public.reviews.ratingLabel')} />
            <Text variant="caption" tone="muted">
              {t('public.reviews.count', { n: data.count })}
            </Text>
          </View>
          <View className="flex-1">
            <RatingHistogram aggregate={data} />
          </View>
        </View>
      ) : data !== undefined ? (
        <Text tone="muted">{t('public.reviews.none')}</Text>
      ) : null}
      {latest.map((review) => (
        <ReviewCard
          key={review.id}
          review={review}
          onHelpful={(helpful) => {
            vote.mutate({ reviewId: review.id, helpful });
          }}
        />
      ))}
      <View className="flex-row flex-wrap gap-2">
        {onSeeAll !== null && data !== undefined && data.count > PREVIEW_COUNT ? (
          <Button variant="outline" size="sm" label={t('public.reviews.seeAll', { n: data.count })} onPress={onSeeAll} />
        ) : null}
        {onWrite !== null ? (
          <Button variant="secondary" size="sm" label={t('customer.reviews.writeTitle')} onPress={onWrite} />
        ) : null}
      </View>
    </View>
  );
}
