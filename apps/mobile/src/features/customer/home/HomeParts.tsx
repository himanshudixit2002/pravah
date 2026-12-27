import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Card,
  Chip,
  cn,
  CountdownTimer,
  FadeIn,
  PressableScale,
  Text,
  tw,
  useReducedMotion,
  useTheme,
} from '@pravah/ui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type Category, type LiveOffer, type WinnerTickerItem } from '../data/marketplace';
import { HorizontalRail } from '../shared/components/Section';

/** The hero search: a large tap target that opens Search with the keyboard up. */
export function HeroSearch({ onPress }: { readonly onPress: () => void }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="search"
      accessibilityLabel={t('public.home.searchPlaceholder')}
      className={cn('h-[52px] flex-row items-center gap-3 rounded-2xl border px-4', tw.card, tw.border)}
      testID="home-search"
    >
      <Ionicons name="search" size={20} color={theme.colors.mutedForeground} />
      <Text tone="muted" className="flex-1" numberOfLines={1}>
        {t('public.home.searchPlaceholder')}
      </Text>
    </PressableScale>
  );
}

export function CategoryRail({
  categories,
  onSelect,
}: {
  readonly categories: readonly Category[];
  readonly onSelect: (category: Category) => void;
}) {
  const { t } = useTranslation();
  return (
    <HorizontalRail accessibilityLabel={t('public.home.categories')}>
      {categories.map((category) => (
        <Chip
          key={category.key}
          label={category.label}
          onPress={() => {
            onSelect(category);
          }}
        />
      ))}
    </HorizontalRail>
  );
}

/** A live "spend and win" campaign with its countdown to the end. */
export function LiveOfferCard({
  offer,
  onPress,
  width,
}: {
  readonly offer: LiveOffer;
  readonly onPress: () => void;
  readonly width: number;
}) {
  const { t } = useTranslation();
  return (
    <Card
      variant="filled"
      padding="md"
      onPress={onPress}
      accessibilityLabel={`${offer.businessName}, ${offer.title}`}
      containerStyle={{ width }}
      testID={`offer-${offer.campaignId}`}
    >
      <View className="gap-2">
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {offer.businessName}
        </Text>
        <Text variant="h4" numberOfLines={2}>
          {offer.title}
        </Text>
        {offer.summary !== null ? (
          <Text variant="bodySm" tone="muted" numberOfLines={2}>
            {offer.summary}
          </Text>
        ) : null}
        {offer.endsAt !== null ? (
          <View className="flex-row items-center gap-1.5">
            <Text variant="caption" tone="muted">
              {t('public.home.endsIn')}
            </Text>
            <CountdownTimer
              target={offer.endsAt}
              textVariant="label"
              expiredLabel={t('public.home.ended')}
              accessibilityLabel={t('public.home.endsIn')}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const TICKER_MS = 4000;

/**
 * Recent winners, one line at a time (masked names). Reduced motion shows the latest three as a
 * still list instead of rotating.
 */
export function WinnersTicker({ winners }: { readonly winners: readonly WinnerTickerItem[] }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const count = winners.length;

  useEffect(() => {
    if (reduced || count <= 1) return undefined;
    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, TICKER_MS);
    return () => {
      clearInterval(timer);
    };
  }, [count, reduced]);

  if (count === 0) return null;
  const line = (winner: WinnerTickerItem) =>
    t('public.home.winnerLine', {
      name: winner.maskedName,
      prize: winner.prizeName,
      business: winner.businessName,
    });
  const shown = reduced ? winners.slice(0, 3) : [winners[index % count] ?? winners[0]];

  return (
    <Card variant="outline" padding="md" testID="winners-ticker">
      <View className="flex-row items-start gap-3" accessibilityLiveRegion="polite">
        <Ionicons name="trophy" size={20} color={theme.colors.accent} />
        <View className="flex-1 gap-1">
          {shown.map((winner) =>
            winner === undefined ? null : reduced ? (
              <Text key={winner.id} variant="bodySm">
                {line(winner)}
              </Text>
            ) : (
              <FadeIn key={winner.id}>
                <Text variant="bodySm">{line(winner)}</Text>
              </FadeIn>
            ),
          )}
        </View>
      </View>
    </Card>
  );
}
