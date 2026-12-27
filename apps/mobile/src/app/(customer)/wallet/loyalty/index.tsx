import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { CardGridSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { LoyaltyCard } from '@/features/customer/engagement/LoyaltyCard';
import { useLoyaltyList } from '@/features/customer/engagement/use-engagement';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

/** Points and tier at every business with a loyalty programme. */
export default function LoyaltyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const loyalty = useLoyaltyList();
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.loyalty.title')}
      subtitle={t('customer.loyalty.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(loyalty.query, {
        available: loyalty.available,
        unavailableDescription: t('customer.unavailable.loyalty'),
        skeleton: <CardGridSkeleton cards={2} />,
        isEmpty: (items) => items.length === 0,
        empty: {
          title: t('customer.loyalty.emptyTitle'),
          description: t('customer.loyalty.emptyDescription'),
        },
      })}
      refreshing={loyalty.query.isRefetching}
      onRefresh={loyalty.available ? () => void loyalty.query.refetch() : undefined}
      testID="loyalty-screen"
    >
      <View className="gap-3">
        {(loyalty.query.data ?? []).map((summary) => (
          <LoyaltyCard
            key={summary.organizationId}
            summary={summary}
            onPress={() => {
              router.push({
                pathname: '/wallet/loyalty/[organizationId]',
                params: { organizationId: summary.organizationId },
              });
            }}
          />
        ))}
      </View>
    </Screen>
  );
}
