import { ListItem, SectionHeader, Text } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { type PointsEntryKind } from '@/features/customer/data/engagement';
import { LoyaltyCard } from '@/features/customer/engagement/LoyaltyCard';
import { useLoyalty } from '@/features/customer/engagement/use-engagement';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';

const ENTRY_KEYS = {
  earn: 'customer.loyalty.kinds.earn',
  redeem: 'customer.loyalty.kinds.redeem',
  expire: 'customer.loyalty.kinds.expire',
  adjust: 'customer.loyalty.kinds.adjust',
  reverse: 'customer.loyalty.kinds.reverse',
} as const satisfies Record<PointsEntryKind, string>;

/** One business's loyalty: balance, tiers and the immutable points history. */
export default function LoyaltyDetailScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const fmt = useFormatters();
  const { organizationId } = useLocalSearchParams<{ organizationId: string }>();
  const loyalty = useLoyalty(organizationId);
  const stateOf = useScreenStateOf();
  const data = loyalty.query.data;

  return (
    <Screen
      title={data?.businessName ?? t('customer.loyalty.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(loyalty.query, {
        available: loyalty.available,
        unavailableDescription: t('customer.unavailable.loyalty'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={loyalty.query.isRefetching}
      onRefresh={loyalty.available ? () => void loyalty.query.refetch() : undefined}
      testID="loyalty-detail-screen"
    >
      {data ? (
        <View className="gap-5">
          <LoyaltyCard summary={data} />
          {data.tiers.length > 0 ? (
            <View className="gap-1">
              <SectionHeader title={t('customer.loyalty.tiers')} />
              {data.tiers.map((tier) => (
                <ListItem
                  key={tier.key}
                  title={tier.name}
                  subtitle={t('customer.loyalty.tierThreshold', { n: tier.threshold })}
                  selected={data.tier?.key === tier.key}
                  chevron={false}
                  divider
                />
              ))}
            </View>
          ) : null}
          <View className="gap-1">
            <SectionHeader title={t('customer.loyalty.history')} />
            {data.history.length === 0 ? (
              <Text tone="muted">{t('customer.loyalty.noHistory')}</Text>
            ) : (
              data.history.map((entry) => (
                <ListItem
                  key={entry.id}
                  title={entry.description ?? t(ENTRY_KEYS[entry.kind])}
                  subtitle={fmt.dateTime(entry.at)}
                  trailing={
                    <Text weight="semibold" tone={entry.delta >= 0 ? 'success' : 'danger'}>
                      {entry.delta >= 0 ? `+${entry.delta}` : String(entry.delta)}
                    </Text>
                  }
                  chevron={false}
                  divider
                />
              ))
            )}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
