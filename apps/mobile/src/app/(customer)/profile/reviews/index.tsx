import { Badge, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { ReviewCard } from '@/features/customer/reviews/ReviewCard';
import { useMyReviews } from '@/features/customer/reviews/use-reviews';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';

/** Reviews the customer wrote, with whether each can still be edited or was moderated. */
export default function MyReviewsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const fmt = useFormatters();
  const mine = useMyReviews();
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.reviews.mineTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(mine.query, {
        available: mine.available,
        unavailableDescription: t('customer.unavailable.reviews'),
        isEmpty: (items) => items.length === 0,
        empty: {
          title: t('customer.reviews.emptyTitle'),
          description: t('customer.reviews.emptyDescription'),
          action: {
            label: t('customer.reviews.findBusinesses'),
            onPress: () => {
              router.push('/search');
            },
          },
        },
      })}
      refreshing={mine.query.isRefetching}
      onRefresh={mine.available ? () => void mine.query.refetch() : undefined}
      testID="my-reviews-screen"
    >
      <View className="gap-4">
        {(mine.query.data ?? []).map((review) => (
          <View key={review.id} className="gap-1.5">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="label" className="flex-1" numberOfLines={1}>
                {review.subject.name}
              </Text>
              {review.status === 'visible' ? null : (
                <Badge
                  label={t(review.status === 'hidden' ? 'customer.reviews.hidden' : 'customer.reviews.removed')}
                  tone="warning"
                  size="sm"
                />
              )}
            </View>
            <ReviewCard review={review} />
            {review.canEdit ? (
              <Text variant="caption" tone="muted">
                {t('customer.reviews.editableUntil', { date: fmt.date(review.editableUntil) })}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </Screen>
  );
}
