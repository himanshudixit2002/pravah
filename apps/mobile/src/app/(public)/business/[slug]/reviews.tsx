import { Button, SegmentedControl } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { REVIEW_SORTS, type ReviewSort } from '@/features/customer/data/reviews';
import { useStorefront } from '@/features/customer/marketplace/use-marketplace';
import { ReviewCard } from '@/features/customer/reviews/ReviewCard';
import { RatingHistogram } from '@/features/customer/reviews/ReviewsSummary';
import { useRatingAggregate, useSubjectReviews, useVoteHelpful } from '@/features/customer/reviews/use-reviews';
import { InlineState } from '@/features/customer/shared/components/InlineState';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

const SORT_KEYS = {
  recent: 'public.reviews.sort.recent',
  highest: 'public.reviews.sort.highest',
  lowest: 'public.reviews.sort.lowest',
  helpful: 'public.reviews.sort.helpful',
} as const satisfies Record<ReviewSort, string>;

/** Every published review of a business, sortable, in keyset pages. */
export default function BusinessReviewsScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const storefront = useStorefront(slug);
  const subjectId = storefront.query.data?.organizationId ?? '';
  const [sort, setSort] = useState<ReviewSort>('recent');
  const aggregate = useRatingAggregate('business', subjectId);
  const reviews = useSubjectReviews('business', subjectId, sort);
  const vote = useVoteHelpful();
  const stateOf = useScreenStateOf();
  const items = reviews.query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Screen
      title={t('public.storefront.reviews')}
      subtitle={storefront.query.data?.name}
      onBack={back}
      edges={['top', 'bottom']}
      testID="business-reviews-screen"
    >
      {aggregate.query.data !== undefined && aggregate.query.data.count > 0 ? (
        <RatingHistogram aggregate={aggregate.query.data} />
      ) : null}
      <SegmentedControl<ReviewSort>
        accessibilityLabel={t('public.reviews.sortLabel')}
        value={sort}
        onChange={setSort}
        size="sm"
        options={REVIEW_SORTS.map((value) => ({ value, label: t(SORT_KEYS[value]) }))}
      />
      <InlineState
        state={stateOf(reviews.query, {
          available: reviews.available,
          unavailableDescription: t('customer.unavailable.reviews'),
          isEmpty: () => items.length === 0,
          empty: { title: t('public.reviews.none') },
        })}
      >
        <View className="gap-3">
          {items.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              onHelpful={(helpful) => {
                vote.mutate({ reviewId: review.id, helpful });
              }}
            />
          ))}
        </View>
        {reviews.query.hasNextPage ? (
          <Button
            variant="ghost"
            label={t('public.reviews.more')}
            loading={reviews.query.isFetchingNextPage}
            onPress={() => void reviews.query.fetchNextPage()}
            fullWidth
          />
        ) : null}
      </InlineState>
    </Screen>
  );
}
