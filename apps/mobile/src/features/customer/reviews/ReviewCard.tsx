import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, Card, cn, Image, Rating, Text, tw, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { type Review } from '../data/reviews';
import { useRelativeTime } from '../shared/use-formatters';

const PHOTO_SIZE = 72;

/** A published review: stars, verified-purchase badge, text, photos and the business's reply. */
export function ReviewCard({
  review,
  onHelpful,
}: {
  readonly review: Review;
  /** Omitted for the author's own reviews (nobody votes on their own). */
  readonly onHelpful?: ((helpful: boolean) => void) | undefined;
}) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const relative = useRelativeTime();
  return (
    <Card variant="outline" padding="md" testID={`review-${review.id}`}>
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-2">
          <Rating
            value={review.rating}
            size={16}
            accessibilityLabel={t('public.reviews.ratingLabel')}
            accessibilityValueText={(current, count) =>
              t('public.reviews.ratingValue', { rating: current, total: count })
            }
          />
          <Text variant="caption" tone="muted">
            {relative(review.postedAt)}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center gap-2">
          <Text variant="label">{review.authorName ?? t('public.reviews.anonymous')}</Text>
          {review.verifiedPurchase ? (
            <Badge
              label={t('public.reviews.verified')}
              tone="success"
              size="sm"
              icon={<Ionicons name="checkmark-circle" size={12} color={theme.colors.success} />}
            />
          ) : null}
        </View>
        {review.title !== null ? <Text weight="semibold">{review.title}</Text> : null}
        {review.body !== null ? <Text variant="bodySm">{review.body}</Text> : null}
        {review.photos.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
            {review.photos.map((uri, index) => (
              <Image
                key={uri}
                source={uri}
                radius={10}
                style={{ width: PHOTO_SIZE, height: PHOTO_SIZE }}
                accessibilityLabel={t('public.reviews.photo', { n: index + 1 })}
              />
            ))}
          </ScrollView>
        ) : null}
        {review.reply !== null ? (
          <View className={cn('gap-1 rounded-xl p-3', tw.muted)}>
            <Text variant="label">{t('public.reviews.reply')}</Text>
            <Text variant="bodySm">{review.reply.body}</Text>
          </View>
        ) : null}
        {onHelpful !== undefined && !review.viewerIsAuthor ? (
          <View className="flex-row items-center gap-2">
            <Button
              size="sm"
              variant={review.viewerHasVoted ? 'secondary' : 'ghost'}
              label={t('public.reviews.helpful', { n: review.helpfulCount })}
              accessibilityState={{ selected: review.viewerHasVoted }}
              onPress={() => {
                onHelpful(!review.viewerHasVoted);
              }}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}
