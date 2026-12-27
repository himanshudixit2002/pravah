import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, Badge, cn, Money, PressableScale, Text, tw, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type SearchHit, type SearchKind } from '../data/marketplace';
import { useFormatters } from '../shared/use-formatters';
import { RatingLine } from './BusinessCardView';

export const SEARCH_KIND_KEYS = {
  business: 'public.search.kinds.business',
  product: 'public.search.kinds.product',
  offer: 'public.search.kinds.offer',
} as const satisfies Record<SearchKind, string>;

/** One search result: a business, a product (with price) or a live offer. */
export function SearchHitRow({ hit, onPress }: { readonly hit: SearchHit; readonly onPress: () => void }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${t(SEARCH_KIND_KEYS[hit.kind])}, ${hit.title}`}
      className={cn('flex-row items-center gap-3 border-b py-3', tw.border)}
      testID={`search-hit-${hit.kind}-${hit.id}`}
    >
      {hit.kind === 'offer' ? (
        <View className={cn('h-10 w-10 items-center justify-center rounded-xl', tw.accent)}>
          <Ionicons name="gift-outline" size={20} color={theme.colors.accentForeground} />
        </View>
      ) : (
        <Avatar name={hit.title} source={hit.imageUrl} size="md" shape="rounded" />
      )}
      <View className="flex-1 gap-0.5">
        <Text variant="label" numberOfLines={1}>
          {hit.title}
        </Text>
        {hit.subtitle !== null ? (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {hit.subtitle}
          </Text>
        ) : null}
        <View className="flex-row flex-wrap items-center gap-2">
          {hit.rating !== null ? <RatingLine rating={hit.rating} /> : null}
          {hit.distanceKm !== null ? (
            <Text variant="caption" tone="muted">
              {fmt.distance(hit.distanceKm)}
            </Text>
          ) : null}
        </View>
      </View>
      {hit.price !== null ? (
        <Money value={hit.price} locale={fmt.locale} variant="label" />
      ) : (
        <Badge label={t(SEARCH_KIND_KEYS[hit.kind])} size="sm" />
      )}
    </PressableScale>
  );
}
