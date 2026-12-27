import { Text } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { InstantWinGame } from '@/features/customer/engagement/InstantWinGame';
import { usePlay, usePlayInstantWin } from '@/features/customer/engagement/use-engagement';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';

/** A granted scratch card or spin: the reveal plays here, with haptics and confetti on a win. */
export default function PlayScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const container = useContainer();
  const describe = useCustomerErrorMessage();
  const { playId } = useLocalSearchParams<{ playId: string }>();
  const play = usePlay(playId);
  const { mutateAsync, error } = usePlayInstantWin();
  const stateOf = useScreenStateOf();
  const onPlay = useCallback(() => mutateAsync(playId).catch(() => null), [mutateAsync, playId]);

  return (
    <Screen
      title={t('customer.play.title')}
      subtitle={play.query.data ? `${play.query.data.businessName} · ${play.query.data.campaignName}` : undefined}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(play.query, {
        available: play.available,
        unavailableDescription: t('customer.unavailable.play'),
        skeleton: <DetailSkeleton />,
      })}
      testID="play-screen"
    >
      {play.query.data ? (
        <View className="gap-4 pt-4">
          <InstantWinGame
            play={play.query.data}
            onPlay={onPlay}
            onRevealed={(outcome) => {
              container.haptics.play(outcome.won ? 'actionConfirmed' : 'attention');
            }}
            onOpenVoucher={(voucherId) => {
              router.replace({ pathname: '/wallet/vouchers/[voucherId]', params: { voucherId } });
            }}
          />
          <InlineError error={error === null ? null : describe(error)} />
          <Text variant="caption" tone="muted" align="center">
            {t('customer.play.fairness')}
          </Text>
        </View>
      ) : null}
    </Screen>
  );
}
