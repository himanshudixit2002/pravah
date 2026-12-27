import { Button, Card, ListItem, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { CardGridSkeleton } from '@/components/Skeletons';
import { type BusinessCard, type HomeFeed } from '../data/marketplace';
import { DrawRow } from '../engagement/DrawRow';
import { BusinessCardView } from '../marketplace/BusinessCardView';
import { useHomeFeed } from '../marketplace/use-marketplace';
import { useNearbyLocation, type NearbyLocation } from '../marketplace/use-nearby';
import { InlineState } from '../shared/components/InlineState';
import { HorizontalRail, Section } from '../shared/components/Section';
import { useScreenStateOf } from '../shared/screen-state';
import { useFormatters } from '../shared/use-formatters';
import { CategoryRail, HeroSearch, LiveOfferCard, WinnersTicker } from './HomeParts';

const RAIL_CARD = 248;
const OFFER_CARD = 260;

function BusinessRail({
  businesses,
  label,
}: {
  readonly businesses: readonly BusinessCard[];
  readonly label: string;
}) {
  const router = useRouter();
  return (
    <HorizontalRail accessibilityLabel={label}>
      {businesses.map((business) => (
        <BusinessCardView
          key={business.organizationId}
          business={business}
          width={RAIL_CARD}
          onPress={() => {
            router.push({ pathname: '/business/[slug]', params: { slug: business.slug } });
          }}
        />
      ))}
    </HorizontalRail>
  );
}

/** "Nearby": explains first, asks for the location permission only when the customer taps. */
function NearbySection({ nearby, location }: { readonly nearby: readonly BusinessCard[]; readonly location: NearbyLocation }) {
  const { t } = useTranslation();
  if (location.access === 'checking') return null;
  if (location.access === 'granted' && location.coords !== null) {
    return nearby.length === 0 ? (
      <Text tone="muted">{t('public.home.nearbyEmpty')}</Text>
    ) : (
      <BusinessRail businesses={nearby} label={t('public.home.nearby')} />
    );
  }
  return (
    <Card variant="outline" padding="md" testID="nearby-prompt">
      <View className="gap-3">
        <Text variant="bodySm" tone="muted">
          {location.access === 'blocked' ? t('public.home.locationBlocked') : t('public.home.locationWhy')}
        </Text>
        {location.access === 'blocked' ? (
          <Button
            variant="secondary"
            label={t('common.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        ) : (
          <Button
            variant="secondary"
            label={t('public.home.useLocation')}
            loading={location.locating}
            onPress={() => void location.request()}
          />
        )}
      </View>
    </Card>
  );
}

function PersonalSections({ feed }: { readonly feed: HomeFeed }) {
  const { t } = useTranslation();
  const router = useRouter();
  const fmt = useFormatters();
  const personal = feed.personal;
  if (personal === null) return null;
  return (
    <>
      {personal.expiringVouchers.length > 0 ? (
        <Section
          title={t('public.home.expiring')}
          actionLabel={t('public.home.seeAll')}
          onActionPress={() => {
            router.navigate('/wallet');
          }}
        >
          <View>
            {personal.expiringVouchers.map((voucher) => (
              <ListItem
                key={voucher.id}
                title={voucher.title}
                subtitle={
                  voucher.expiresAt === null
                    ? voucher.businessName
                    : `${voucher.businessName} · ${t('public.home.expiresOn', { date: fmt.date(voucher.expiresAt) })}`
                }
                onPress={() => {
                  router.push({ pathname: '/wallet/vouchers/[voucherId]', params: { voucherId: voucher.id } });
                }}
                divider
              />
            ))}
          </View>
        </Section>
      ) : null}
      {personal.upcomingDraws.length > 0 ? (
        <Section
          title={t('public.home.upcomingDraws')}
          actionLabel={t('public.home.seeAll')}
          onActionPress={() => {
            router.push('/wallet/draws');
          }}
        >
          <View>
            {personal.upcomingDraws.map((draw) => (
              <DrawRow
                key={draw.id}
                draw={draw}
                onPress={() => {
                  router.push({ pathname: '/draw/[id]', params: { id: draw.id } });
                }}
              />
            ))}
          </View>
        </Section>
      ) : null}
      {personal.following.length > 0 ? (
        <Section
          title={t('public.home.following')}
          actionLabel={t('public.home.seeAll')}
          onActionPress={() => {
            router.push('/home/following');
          }}
        >
          <BusinessRail businesses={personal.following} label={t('public.home.following')} />
        </Section>
      ) : null}
    </>
  );
}

/**
 * The marketplace home (SPEC Home page): search, categories, live campaigns with countdowns,
 * recent winners, featured and new businesses, trending offers and nearby businesses; signed-in
 * customers also get their followed businesses, expiring vouchers and upcoming draws.
 */
export function MarketplaceHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const location = useNearbyLocation();
  const feed = useHomeFeed(location.coords);
  const stateOf = useScreenStateOf();
  const data = feed.query.data;
  const openOffer = (slug: string, campaignId: string) => {
    router.push({ pathname: '/business/[slug]/offers/[campaignId]', params: { slug, campaignId } });
  };

  return (
    <View className="gap-6" testID="marketplace-home">
      <HeroSearch
        onPress={() => {
          router.push('/search');
        }}
      />
      <InlineState
        state={stateOf(feed.query, {
          available: feed.available,
          unavailableDescription: t('public.unavailable.home'),
          skeleton: <CardGridSkeleton cards={4} />,
        })}
      >
        {data ? (
          <View className="gap-6">
            {data.categories.length > 0 ? (
              <CategoryRail
                categories={data.categories}
                onSelect={(category) => {
                  router.push({ pathname: '/search', params: { category: category.key } });
                }}
              />
            ) : null}
            <PersonalSections feed={data} />
            {data.liveOffers.length > 0 ? (
              <Section title={t('public.home.liveOffers')}>
                <HorizontalRail accessibilityLabel={t('public.home.liveOffers')}>
                  {data.liveOffers.map((offer) => (
                    <LiveOfferCard
                      key={offer.campaignId}
                      offer={offer}
                      width={OFFER_CARD}
                      onPress={() => {
                        openOffer(offer.businessSlug, offer.campaignId);
                      }}
                    />
                  ))}
                </HorizontalRail>
              </Section>
            ) : null}
            {data.winners.length > 0 ? (
              <Section title={t('public.home.winners')}>
                <WinnersTicker winners={data.winners} />
              </Section>
            ) : null}
            {data.featured.length > 0 ? (
              <Section title={t('public.home.featured')}>
                <BusinessRail businesses={data.featured} label={t('public.home.featured')} />
              </Section>
            ) : null}
            {data.trendingOffers.length > 0 ? (
              <Section title={t('public.home.trending')}>
                <HorizontalRail accessibilityLabel={t('public.home.trending')}>
                  {data.trendingOffers.map((offer) => (
                    <LiveOfferCard
                      key={offer.campaignId}
                      offer={offer}
                      width={OFFER_CARD}
                      onPress={() => {
                        openOffer(offer.businessSlug, offer.campaignId);
                      }}
                    />
                  ))}
                </HorizontalRail>
              </Section>
            ) : null}
            {data.newlyJoined.length > 0 ? (
              <Section title={t('public.home.newlyJoined')}>
                <BusinessRail businesses={data.newlyJoined} label={t('public.home.newlyJoined')} />
              </Section>
            ) : null}
            <Section title={t('public.home.nearby')}>
              <NearbySection nearby={data.nearby} location={location} />
            </Section>
          </View>
        ) : null}
      </InlineState>
    </View>
  );
}
