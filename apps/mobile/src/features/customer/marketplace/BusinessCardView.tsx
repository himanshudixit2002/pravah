import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, Badge, Card, Image, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type BusinessCard, type RatingSummary } from '../data/marketplace';
import { formatRating } from '../shared/format';
import { useFormatters } from '../shared/use-formatters';

export function RatingLine({ rating }: { readonly rating: RatingSummary }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  if (rating.average === null || rating.count === 0) {
    return (
      <Text variant="caption" tone="muted">
        {t('public.business.noRatings')}
      </Text>
    );
  }
  return (
    <View
      className="flex-row items-center gap-1"
      accessible
      accessibilityLabel={t('public.business.ratingA11y', {
        rating: formatRating(rating.average),
        n: rating.count,
      })}
    >
      <Ionicons name="star" size={12} color={theme.colors.warning} />
      <Text variant="caption" weight="semibold">
        {formatRating(rating.average)}
      </Text>
      <Text variant="caption" tone="muted">
        {`(${rating.count})`}
      </Text>
    </View>
  );
}

/** A business tile for rails and grids: cover, logo, name, category, rating, open now, distance. */
export function BusinessCardView({
  business,
  onPress,
  width,
}: {
  readonly business: BusinessCard;
  readonly onPress: () => void;
  /** Fixed width inside horizontal rails; grids leave it out. */
  readonly width?: number | undefined;
}) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const meta = [
    business.primaryCategory,
    business.distanceKm === null ? null : fmt.distance(business.distanceKm),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <Card
      variant="outline"
      padding="none"
      onPress={onPress}
      accessibilityLabel={business.name}
      containerStyle={width === undefined ? undefined : { width }}
      testID={`business-${business.slug}`}
    >
      <Image
        source={business.coverUrl}
        aspectRatio={16 / 9}
        className="w-full"
        radius={16}
        accessibilityLabel=""
        fallback={<View className="flex-1 bg-muted dark:bg-muted-dark" />}
      />
      <View className="gap-1.5 p-3">
        <View className="flex-row items-center gap-2">
          <Avatar name={business.name} source={business.logoUrl} size="sm" shape="rounded" />
          <Text variant="label" className="flex-1" numberOfLines={1}>
            {business.name}
          </Text>
          {business.verified ? (
            <Ionicons
              name="checkmark-circle"
              size={16}
              color={theme.colors.primary}
              accessibilityLabel={t('public.business.verified')}
            />
          ) : null}
        </View>
        {meta !== '' ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        <View className="flex-row flex-wrap items-center gap-2">
          <RatingLine rating={business.rating} />
          {business.openNow === null ? null : (
            <Badge
              label={business.openNow ? t('public.business.open') : t('public.business.closed')}
              tone={business.openNow ? 'success' : 'neutral'}
              size="sm"
            />
          )}
          {business.hasLiveOffers ? (
            <Badge label={t('public.business.offers')} tone="accent" size="sm" />
          ) : null}
        </View>
      </View>
    </Card>
  );
}
