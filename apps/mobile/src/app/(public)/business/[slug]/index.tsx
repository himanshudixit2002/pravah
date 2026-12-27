import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { StorefrontView } from '@/features/customer/marketplace/StorefrontView';
import { useFollowToggle, useStorefront } from '@/features/customer/marketplace/use-marketplace';
import { ReviewsSummary } from '@/features/customer/reviews/ReviewsSummary';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';
import { useForwardParam } from '@/features/customer/shared/use-forward-param';
import { useNow } from '@/features/customer/shared/use-now';
import { useViewer } from '@/features/customer/shared/use-viewer';

/** A business's public storefront (anyone; following and reviewing need an account). */
export default function StorefrontScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const viewer = useViewer();
  const nowMs = useNow(60_000);
  const describe = useCustomerErrorMessage();
  const { slug, campaignId } = useLocalSearchParams<{ slug: string; campaignId?: string }>();
  // Campaign links reach the storefront with `campaignId` (the shell's routeForTarget).
  useForwardParam('campaignId', campaignId, (id) => ({
    pathname: '/business/[slug]/offers/[campaignId]',
    params: { slug, campaignId: id },
  }));
  const storefront = useStorefront(slug);
  const follow = useFollowToggle(slug);
  const stateOf = useScreenStateOf();
  const data = storefront.query.data;

  return (
    <Screen
      title={data?.name ?? t('public.storefront.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(storefront.query, {
        available: storefront.available,
        unavailableDescription: t('public.unavailable.storefront'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={storefront.query.isRefetching}
      onRefresh={storefront.available ? () => void storefront.query.refetch() : undefined}
      testID="storefront-screen"
    >
      {data ? (
        <>
          <StorefrontView
            storefront={data}
            nowMs={nowMs}
            signedIn={viewer.signedIn}
            following={data.following}
            followPending={follow.isPending}
            onToggleFollow={() => {
              if (!viewer.signedIn) {
                router.push('/sign-in');
                return;
              }
              follow.mutate({ organizationId: data.organizationId, follow: !data.following });
            }}
            onOpenLink={(url) => void Linking.openURL(url)}
            onOpenProduct={(product) => {
              router.push({
                pathname: '/business/[slug]/product/[productSlug]',
                params: { slug, productSlug: product.slug },
              });
            }}
            onOpenOffer={(id) => {
              router.push({ pathname: '/business/[slug]/offers/[campaignId]', params: { slug, campaignId: id } });
            }}
            reviews={
              <ReviewsSummary
                subjectType="business"
                subjectId={data.organizationId}
                onSeeAll={() => {
                  router.push({ pathname: '/business/[slug]/reviews', params: { slug } });
                }}
                onWrite={
                  viewer.signedIn
                    ? () => {
                        router.push({
                          pathname: '/profile/reviews/new',
                          params: {
                            subjectType: 'business',
                            subjectId: data.organizationId,
                            organizationId: data.organizationId,
                            name: data.name,
                          },
                        });
                      }
                    : null
                }
              />
            }
          />
          <InlineError error={follow.error === null ? null : describe(follow.error)} />
        </>
      ) : null}
    </Screen>
  );
}
