import { Badge, ListItem } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { WINNER_STATUS_KEYS, winnerTone } from '@/features/customer/engagement/prize-claim';
import { useWinnings } from '@/features/customer/engagement/use-engagement';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

/** Prizes the customer won in lucky draws, with what each one still needs. */
export default function WinningsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const winnings = useWinnings();
  const stateOf = useScreenStateOf();

  return (
    <Screen
      title={t('customer.winnings.title')}
      subtitle={t('customer.winnings.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(winnings.query, {
        available: winnings.available,
        unavailableDescription: t('customer.unavailable.winnings'),
        isEmpty: (items) => items.length === 0,
        empty: {
          title: t('customer.winnings.emptyTitle'),
          description: t('customer.winnings.emptyDescription'),
        },
      })}
      refreshing={winnings.query.isRefetching}
      onRefresh={winnings.available ? () => void winnings.query.refetch() : undefined}
      testID="winnings-screen"
    >
      <View>
        {(winnings.query.data ?? []).map((winning) => (
          <ListItem
            key={winning.id}
            title={winning.prizeName}
            subtitle={`${winning.businessName} · ${winning.drawName}`}
            trailing={
              <Badge
                label={t(WINNER_STATUS_KEYS[winning.status])}
                tone={winnerTone(winning.status)}
                size="sm"
              />
            }
            onPress={() => {
              router.push({ pathname: '/wallet/winnings/[winnerId]', params: { winnerId: winning.id } });
            }}
            divider
          />
        ))}
      </View>
    </Screen>
  );
}
