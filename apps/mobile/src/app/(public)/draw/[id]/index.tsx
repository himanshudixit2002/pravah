import { Badge, Button, Card, CountdownTimer, LiveDrawReveal, ListItem, Text } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { DrawResults } from '@/features/customer/engagement/DrawResults';
import { DRAW_STATUS_KEYS, drawTone } from '@/features/customer/engagement/DrawRow';
import { useDraw } from '@/features/customer/engagement/use-engagement';
import { Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useForwardParam } from '@/features/customer/shared/use-forward-param';
import { useFormatters } from '@/features/customer/shared/use-formatters';
import { useViewer } from '@/features/customer/shared/use-viewer';

/**
 * A lucky draw's public page: countdown and prizes before, the live reveal with confetti when it
 * runs, results and the provably fair proof after. It polls while the draw is live.
 */
export default function DrawScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const back = useBack();
  const container = useContainer();
  const fmt = useFormatters();
  const viewer = useViewer();
  const { id, winnerId } = useLocalSearchParams<{ id: string; winnerId?: string }>();
  // "You won" notifications carry the winner id: signed-in winners go straight to their prize.
  useForwardParam('winnerId', viewer.signedIn ? winnerId : undefined, (value) => ({
    pathname: '/wallet/winnings/[winnerId]',
    params: { winnerId: value },
  }));
  const draw = useDraw(id);
  const stateOf = useScreenStateOf();
  const [revealed, setRevealed] = useState(false);
  const data = draw.query.data;
  const topWinner = data?.results.find((result) => !result.isAlternate && result.rank === 1) ?? null;
  const live = data?.status === 'committed' || data?.status === 'running';

  return (
    <Screen
      title={data?.name ?? t('public.draw.title')}
      subtitle={data?.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(draw.query, {
        available: draw.available,
        unavailableDescription: t('public.unavailable.draw'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={draw.query.isRefetching}
      onRefresh={draw.available ? () => void draw.query.refetch() : undefined}
      testID="draw-screen"
    >
      {data ? (
        <View className="gap-6">
          <View className="flex-row flex-wrap items-center gap-2">
            <Badge label={t(DRAW_STATUS_KEYS[data.status])} tone={drawTone(data.status)} />
            <Text variant="caption" tone="muted">
              {t('public.draw.entries', { n: data.entryCount })}
            </Text>
            {data.myEntries > 0 ? (
              <Badge label={t('public.draw.myEntries', { n: data.myEntries })} tone="success" size="sm" />
            ) : null}
          </View>

          {data.status === 'scheduled' && data.scheduledAt !== null ? (
            <Card variant="elevated" padding="lg">
              <View className="items-center gap-3">
                <Text variant="label" tone="muted">
                  {t('public.draw.startsIn')}
                </Text>
                <CountdownTimer
                  target={data.scheduledAt}
                  variant="segments"
                  labels={{
                    days: t('public.countdown.days'),
                    hours: t('public.countdown.hours'),
                    minutes: t('public.countdown.minutes'),
                    seconds: t('public.countdown.seconds'),
                  }}
                  expiredLabel={t('public.draw.startingNow')}
                  accessibilityLabel={t('public.draw.startsIn')}
                  onExpire={() => void draw.query.refetch()}
                />
                <Text variant="caption" tone="muted">
                  {fmt.dateTime(data.scheduledAt)}
                </Text>
              </View>
            </Card>
          ) : null}

          {live || (data.status === 'completed' && topWinner !== null && !revealed) ? (
            <Card variant="elevated" padding="lg" testID="live-draw">
              <LiveDrawReveal
                winnerName={topWinner?.winnerName ?? ''}
                start={data.status === 'completed' && topWinner !== null}
                onRevealed={() => {
                  setRevealed(true);
                  container.haptics.play('actionConfirmed');
                }}
                idleLabel={t('public.draw.liveSoon')}
                drawingLabel={t('public.draw.drawing')}
                winnerLabel={t('public.draw.winner')}
                detail={topWinner === null ? undefined : <Text tone="muted">{topWinner.prizeName}</Text>}
                confetti
              />
            </Card>
          ) : null}

          {data.status === 'completed' ? (
            <Section title={t('public.draw.results')}>
              <DrawResults results={data.results} tiers={data.tiers} />
              <Button
                variant="outline"
                label={t('public.draw.verify')}
                onPress={() => {
                  router.push({ pathname: '/draw/[id]/verify', params: { id } });
                }}
                fullWidth
                testID="draw-verify"
              />
            </Section>
          ) : null}

          {data.status === 'cancelled' ? <Text tone="muted">{t('public.draw.cancelled')}</Text> : null}

          {data.tiers.length > 0 ? (
            <Section title={t('public.draw.prizes')}>
              <View>
                {data.tiers.map((tier) => (
                  <ListItem
                    key={tier.tierNo}
                    title={tier.prizeName}
                    subtitle={t('public.draw.tierLine', { tier: tier.name, n: tier.winnerCount })}
                    chevron={false}
                    divider
                  />
                ))}
              </View>
            </Section>
          ) : null}

          {data.seedCommitment !== null && data.status !== 'completed' ? (
            <Section title={t('public.draw.fairness')}>
              <Text variant="bodySm" tone="muted">
                {t('public.draw.fairnessHelp')}
              </Text>
              <Text variant="mono" selectable numberOfLines={2}>
                {t('public.draw.commitment', { hash: data.seedCommitment })}
              </Text>
              {data.entropy !== null ? (
                <Text variant="mono" selectable>
                  {t('public.draw.entropy', { value: data.entropy })}
                </Text>
              ) : null}
            </Section>
          ) : null}

          <Button
            variant="ghost"
            label={t('public.campaign.visit', { business: data.businessName })}
            onPress={() => {
              router.push({ pathname: '/business/[slug]', params: { slug: data.businessSlug } });
            }}
            fullWidth
          />
        </View>
      ) : null}
    </Screen>
  );
}
