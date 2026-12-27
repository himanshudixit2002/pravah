import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Button, Card, CountdownTimer, Text, useTheme } from '@pravah/ui-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { useCampaign } from '@/features/customer/marketplace/use-marketplace';
import { Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useFormatters } from '@/features/customer/shared/use-formatters';
import { useViewer } from '@/features/customer/shared/use-viewer';

/** A live offer or "spend and win" campaign: what it gives, until when, and its terms. */
export default function CampaignScreen() {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const back = useBack();
  const fmt = useFormatters();
  const viewer = useViewer();
  const { slug, campaignId } = useLocalSearchParams<{ slug: string; campaignId: string }>();
  const campaign = useCampaign(slug, campaignId);
  const stateOf = useScreenStateOf();
  const data = campaign.query.data;

  return (
    <Screen
      title={t('public.campaign.title')}
      subtitle={data?.businessName}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(campaign.query, {
        available: campaign.available,
        unavailableDescription: t('public.unavailable.campaign'),
        skeleton: <DetailSkeleton />,
      })}
      refreshing={campaign.query.isRefetching}
      onRefresh={campaign.available ? () => void campaign.query.refetch() : undefined}
      testID="campaign-screen"
    >
      {data ? (
        <View className="gap-5">
          <Card variant="elevated" padding="lg">
            <View className="gap-3">
              <Badge
                label={data.active ? t('public.campaign.live') : t('public.campaign.ended')}
                tone={data.active ? 'accent' : 'neutral'}
                size="sm"
              />
              <Text variant="h2">{data.title}</Text>
              {data.summary !== null ? <Text tone="muted">{data.summary}</Text> : null}
              {data.active && data.endsAt !== null ? (
                <View className="gap-1">
                  <Text variant="caption" tone="muted">
                    {t('public.home.endsIn')}
                  </Text>
                  <CountdownTimer
                    target={data.endsAt}
                    variant="segments"
                    labels={{
                      days: t('public.countdown.days'),
                      hours: t('public.countdown.hours'),
                      minutes: t('public.countdown.minutes'),
                      seconds: t('public.countdown.seconds'),
                    }}
                    expiredLabel={t('public.home.ended')}
                    accessibilityLabel={t('public.home.endsIn')}
                  />
                </View>
              ) : (
                <Text variant="caption" tone="muted">
                  {data.endsAt === null
                    ? t('public.campaign.since', { date: fmt.date(data.startsAt) })
                    : t('public.campaign.period', { from: fmt.date(data.startsAt), to: fmt.date(data.endsAt) })}
                </Text>
              )}
            </View>
          </Card>

          {data.highlights.length > 0 ? (
            <Section title={t('public.campaign.howToEarn')}>
              <View className="gap-2">
                {data.highlights.map((line) => (
                  <View key={line} className="flex-row items-start gap-2">
                    <Ionicons name="gift-outline" size={18} color={theme.colors.accent} />
                    <Text className="flex-1">{line}</Text>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          <View className="gap-2">
            {data.active ? (
              <Button
                label={viewer.signedIn ? t('public.campaign.scanToClaim') : t('public.campaign.signInToClaim')}
                onPress={() => {
                  router.push(viewer.signedIn ? '/scan' : '/sign-in');
                }}
                fullWidth
                size="lg"
              />
            ) : null}
            {data.drawId !== null ? (
              <Button
                variant="secondary"
                label={t('public.campaign.seeDraw')}
                onPress={() => {
                  if (data.drawId !== null) router.push({ pathname: '/draw/[id]', params: { id: data.drawId } });
                }}
                fullWidth
              />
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

          {data.terms !== null ? (
            <Section title={t('public.campaign.terms')}>
              <Text variant="bodySm" tone="muted">
                {data.terms}
              </Text>
            </Section>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
