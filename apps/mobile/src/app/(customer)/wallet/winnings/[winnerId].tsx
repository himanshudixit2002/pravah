import { Badge, Card, CountdownTimer, Money, Text } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import {
  canClaimPrize,
  WINNER_STATUS_KEYS,
  winnerTone,
} from '@/features/customer/engagement/prize-claim';
import { PrizeClaimForm } from '@/features/customer/engagement/PrizeClaimForm';
import { useClaimPrize, useWinning } from '@/features/customer/engagement/use-engagement';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';
import { useFormatters } from '@/features/customer/shared/use-formatters';
import { useNow } from '@/features/customer/shared/use-now';

/** A won prize: its status, the claim deadline and the delivery or pickup claim form. */
export default function WinningScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const fmt = useFormatters();
  const nowMs = useNow();
  const describe = useCustomerErrorMessage();
  const { winnerId } = useLocalSearchParams<{ winnerId: string }>();
  const winning = useWinning(winnerId);
  const claim = useClaimPrize();
  const stateOf = useScreenStateOf();
  const data = winning.query.data;

  return (
    <Screen
      title={t('customer.winnings.detailTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(winning.query, {
        available: winning.available,
        unavailableDescription: t('customer.unavailable.winnings'),
        skeleton: <DetailSkeleton />,
      })}
      testID="winning-screen"
    >
      {data ? (
        <View className="gap-5">
          <Card variant="elevated" padding="lg">
            <View className="gap-2">
              <Badge
                label={t(WINNER_STATUS_KEYS[data.status])}
                tone={winnerTone(data.status)}
                size="sm"
              />
              <Text variant="h2">{data.prizeName}</Text>
              <Text tone="muted">{`${data.businessName} · ${data.drawName}`}</Text>
              {data.prizeValue !== null ? (
                <Money value={data.prizeValue} locale={fmt.locale} tone="primary" />
              ) : null}
              <Text variant="caption" tone="muted">
                {t('customer.winnings.announced', { date: fmt.date(data.announcedAt) })}
              </Text>
            </View>
          </Card>
          {data.claimDeadline !== null && (data.status === 'notified' || data.status === 'verified') ? (
            <View className="flex-row items-center gap-2">
              <Text variant="label">{t('customer.winnings.deadline')}</Text>
              <CountdownTimer
                target={data.claimDeadline}
                textVariant="label"
                expiredLabel={t('customer.winnings.deadlinePassed')}
              />
            </View>
          ) : null}
          {data.fulfilmentNote !== null ? <Text tone="muted">{data.fulfilmentNote}</Text> : null}
          {data.status === 'notified' ? (
            <Text tone="muted">{t('customer.winnings.verifying')}</Text>
          ) : null}
          {canClaimPrize(data, nowMs) ? (
            <>
              <Text variant="h4">{t('customer.winnings.claimTitle')}</Text>
              <PrizeClaimForm
                winning={data}
                submitting={claim.isPending}
                onSubmit={(input) => {
                  claim.mutate(input);
                }}
              />
              <InlineError error={claim.error === null ? null : describe(claim.error)} />
            </>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
