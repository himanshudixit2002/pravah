import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Avatar,
  Badge,
  Button,
  Card,
  cn,
  Image,
  Money,
  PressableScale,
  Text,
  tw,
  useTheme,
} from '@pravah/ui-native';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type ProductCard, type Storefront, type Weekday } from '../data/marketplace';
import { LiveOfferCard } from '../home/HomeParts';
import { HorizontalRail, Section } from '../shared/components/Section';
import { useFormatters } from '../shared/use-formatters';
import { RatingLine } from './BusinessCardView';
import { contactActions, hoursFor, weekdayIn, weekHours } from './storefront-model';

const WEEKDAY_KEYS = {
  mon: 'public.storefront.days.mon',
  tue: 'public.storefront.days.tue',
  wed: 'public.storefront.days.wed',
  thu: 'public.storefront.days.thu',
  fri: 'public.storefront.days.fri',
  sat: 'public.storefront.days.sat',
  sun: 'public.storefront.days.sun',
} as const satisfies Record<Weekday, string>;

const STORY_PREVIEW = 4;

export interface StorefrontViewProps {
  readonly storefront: Storefront;
  readonly nowMs: number;
  readonly signedIn: boolean;
  readonly following: boolean;
  readonly followPending: boolean;
  readonly onToggleFollow: () => void;
  readonly onOpenLink: (url: string) => void;
  readonly onOpenProduct: (product: ProductCard) => void;
  readonly onOpenOffer: (campaignId: string) => void;
  /** The reviews block (its own data and states). */
  readonly reviews: ReactNode;
}

function ActionButton({
  icon,
  label,
  onPress,
}: {
  readonly icon: 'call' | 'logo-whatsapp' | 'navigate';
  readonly label: string;
  readonly onPress: () => void;
}) {
  const { theme } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      haptic="light"
      className={cn('flex-1 items-center gap-1 rounded-xl py-3', tw.secondary)}
    >
      <Ionicons name={icon} size={22} color={theme.colors.secondaryForeground} />
      <Text variant="caption" tone="default">
        {label}
      </Text>
    </PressableScale>
  );
}

/** A business's storefront: hero, contact actions, follow, story, offers, products, reviews, map. */
export function StorefrontView({
  storefront,
  nowMs,
  signedIn,
  following,
  followPending,
  onToggleFollow,
  onOpenLink,
  onOpenProduct,
  onOpenOffer,
  reviews,
}: StorefrontViewProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const [storyOpen, setStoryOpen] = useState(false);
  const links = contactActions(storefront.contact, storefront.location, storefront.name);
  const today = weekdayIn(nowMs, storefront.timezone);
  const todayWindows = hoursFor(storefront.hours, today);

  return (
    <View className="gap-6" testID="storefront">
      <View className="gap-3">
        <Image
          source={storefront.coverUrl}
          aspectRatio={16 / 9}
          className="w-full"
          radius={20}
          accessibilityLabel={t('public.storefront.cover', { business: storefront.name })}
          fallback={<View className={cn('flex-1', tw.muted)} />}
        />
        <View className="flex-row items-center gap-3">
          <Avatar name={storefront.name} source={storefront.logoUrl} size="lg" shape="rounded" />
          <View className="flex-1 gap-1">
            <View className="flex-row items-center gap-1.5">
              <Text variant="h3" numberOfLines={2} className="shrink">
                {storefront.name}
              </Text>
              {storefront.verified ? (
                <Ionicons
                  name="checkmark-circle"
                  size={18}
                  color={theme.colors.primary}
                  accessibilityLabel={t('public.business.verified')}
                />
              ) : null}
            </View>
            {storefront.categories.length > 0 ? (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {storefront.categories.join(' · ')}
              </Text>
            ) : null}
            <View className="flex-row flex-wrap items-center gap-2">
              <RatingLine rating={storefront.rating} />
              {storefront.openNow === null ? null : (
                <Badge
                  label={storefront.openNow ? t('public.business.open') : t('public.business.closed')}
                  tone={storefront.openNow ? 'success' : 'neutral'}
                  size="sm"
                />
              )}
            </View>
          </View>
        </View>
        {storefront.tagline !== null ? <Text tone="muted">{storefront.tagline}</Text> : null}
        <View className="flex-row gap-2">
          {links.call !== null ? (
            <ActionButton
              icon="call"
              label={t('public.storefront.call')}
              onPress={() => {
                if (links.call !== null) onOpenLink(links.call);
              }}
            />
          ) : null}
          {links.whatsapp !== null ? (
            <ActionButton
              icon="logo-whatsapp"
              label={t('public.storefront.whatsapp')}
              onPress={() => {
                if (links.whatsapp !== null) onOpenLink(links.whatsapp);
              }}
            />
          ) : null}
          {links.directions !== null ? (
            <ActionButton
              icon="navigate"
              label={t('public.storefront.directions')}
              onPress={() => {
                if (links.directions !== null) onOpenLink(links.directions);
              }}
            />
          ) : null}
        </View>
        <Button
          variant={following ? 'outline' : 'primary'}
          label={
            !signedIn
              ? t('public.storefront.signInToFollow')
              : following
                ? t('public.storefront.following')
                : t('public.storefront.follow')
          }
          accessibilityState={{ selected: following }}
          loading={followPending}
          onPress={onToggleFollow}
          fullWidth
          testID="storefront-follow"
        />
        <Text variant="caption" tone="muted" align="center">
          {t('public.storefront.followers', { n: storefront.followerCount })}
        </Text>
      </View>

      {storefront.offers.length > 0 ? (
        <Section title={t('public.storefront.offers')}>
          <HorizontalRail accessibilityLabel={t('public.storefront.offers')}>
            {storefront.offers.map((offer) => (
              <LiveOfferCard
                key={offer.campaignId}
                offer={offer}
                width={260}
                onPress={() => {
                  onOpenOffer(offer.campaignId);
                }}
              />
            ))}
          </HorizontalRail>
        </Section>
      ) : null}

      {storefront.story !== null ? (
        <Section title={t('public.storefront.story')}>
          <Text numberOfLines={storyOpen ? undefined : STORY_PREVIEW}>{storefront.story}</Text>
          <Button
            variant="link"
            size="sm"
            label={storyOpen ? t('public.storefront.less') : t('public.storefront.more')}
            onPress={() => {
              setStoryOpen((open) => !open);
            }}
          />
        </Section>
      ) : null}

      {storefront.products.length > 0 ? (
        <Section title={t('public.storefront.products')}>
          <View className="flex-row flex-wrap gap-3">
            {storefront.products.map((product) => (
              <Card
                key={product.productId}
                variant="outline"
                padding="none"
                onPress={() => {
                  onOpenProduct(product);
                }}
                accessibilityLabel={product.name}
                containerStyle={{ flexBasis: '47%', flexGrow: 1 }}
                testID={`product-${product.slug}`}
              >
                <Image
                  source={product.imageUrl}
                  aspectRatio={1}
                  className="w-full"
                  radius={16}
                  accessibilityLabel=""
                  fallback={<View className={cn('flex-1', tw.muted)} />}
                />
                <View className="gap-1 p-3">
                  <Text variant="label" numberOfLines={2}>
                    {product.name}
                  </Text>
                  <View className="flex-row items-baseline gap-1.5">
                    <Money value={product.price} locale={fmt.locale} variant="label" />
                    {product.mrp !== null && product.mrp.amount !== product.price.amount ? (
                      <Text variant="caption" tone="muted" style={{ textDecorationLine: 'line-through' }}>
                        {fmt.money(product.mrp)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </Card>
            ))}
          </View>
        </Section>
      ) : null}

      <Section title={t('public.storefront.reviews')}>{reviews}</Section>

      {storefront.location !== null ? (
        <Section title={t('public.storefront.location')}>
          <Card variant="filled" padding="md" testID="storefront-map">
            <View className="flex-row items-center gap-3">
              <View className={cn('h-14 w-14 items-center justify-center rounded-2xl', tw.primary)}>
                <Ionicons name="location" size={28} color={theme.colors.primaryForeground} />
              </View>
              <View className="flex-1 gap-0.5">
                <Text variant="label">{storefront.location.addressLine}</Text>
                {storefront.location.city !== null ? (
                  <Text variant="caption" tone="muted">
                    {storefront.location.city}
                  </Text>
                ) : null}
              </View>
              {links.directions !== null ? (
                <Button
                  size="sm"
                  variant="secondary"
                  label={t('public.storefront.directions')}
                  onPress={() => {
                    if (links.directions !== null) onOpenLink(links.directions);
                  }}
                />
              ) : null}
            </View>
          </Card>
        </Section>
      ) : null}

      {storefront.hours.length > 0 ? (
        <Section title={t('public.storefront.hours')}>
          <View className="gap-1.5">
            {weekHours(storefront.hours).map(({ day, windows }) => (
              <View key={day} className="flex-row justify-between gap-3">
                <Text variant="bodySm" weight={day === today ? 'semibold' : 'regular'}>
                  {t(WEEKDAY_KEYS[day])}
                </Text>
                <Text variant="bodySm" tone={windows.length === 0 ? 'muted' : 'default'} weight={day === today ? 'semibold' : 'regular'}>
                  {windows.length === 0
                    ? t('public.storefront.closedAllDay')
                    : windows
                        .map((window) => `${fmt.timeOfDay(window.opens)}–${fmt.timeOfDay(window.closes)}`)
                        .join(', ')}
                </Text>
              </View>
            ))}
          </View>
          {todayWindows.length === 0 ? null : (
            <Text variant="caption" tone="muted">
              {t('public.storefront.timezone', { zone: storefront.timezone })}
            </Text>
          )}
        </Section>
      ) : null}
    </View>
  );
}
