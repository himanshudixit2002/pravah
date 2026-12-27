import Ionicons from '@expo/vector-icons/Ionicons';
import { Card, Text, useTheme } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { DrawResults } from '@/features/customer/engagement/DrawResults';
import { useDrawVerification } from '@/features/customer/engagement/use-engagement';
import { Section } from '@/features/customer/shared/components/Section';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';

function Check({ ok, label }: { readonly ok: boolean; readonly label: string }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  return (
    <View
      className="flex-row items-center gap-2"
      accessible
      accessibilityLabel={`${label}: ${ok ? t('public.verify.passed') : t('public.verify.failed')}`}
    >
      <Ionicons
        name={ok ? 'checkmark-circle' : 'close-circle'}
        size={20}
        color={ok ? theme.colors.success : theme.colors.destructive}
      />
      <Text className="flex-1">{label}</Text>
    </View>
  );
}

function ProofField({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View className="gap-0.5">
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="mono" selectable>
        {value}
      </Text>
    </View>
  );
}

/**
 * Provably fair verification: the revealed seed matches the commitment published before the draw,
 * the entry list matches its hash, and re-running the published algorithm reproduces the winners.
 */
export default function DrawVerifyScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const { id } = useLocalSearchParams<{ id: string }>();
  const verification = useDrawVerification(id);
  const stateOf = useScreenStateOf();
  const data = verification.query.data;
  const allPassed =
    data !== undefined &&
    data.checks.seedMatchesCommitment &&
    data.checks.entryListMatches &&
    data.checks.winnersReproduced;

  return (
    <Screen
      title={t('public.verify.title')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(verification.query, {
        available: verification.available,
        unavailableDescription: t('public.unavailable.verify'),
        skeleton: <DetailSkeleton />,
      })}
      testID="draw-verify-screen"
    >
      {data ? (
        <View className="gap-5">
          <Card variant="outline" padding="md">
            <View className="gap-3" accessibilityLiveRegion="polite">
              <Text variant="h4">{allPassed ? t('public.verify.verified') : t('public.verify.notVerified')}</Text>
              <Check ok={data.checks.seedMatchesCommitment} label={t('public.verify.seedCheck')} />
              <Check ok={data.checks.entryListMatches} label={t('public.verify.entriesCheck')} />
              <Check ok={data.checks.winnersReproduced} label={t('public.verify.winnersCheck')} />
            </View>
          </Card>
          <Section title={t('public.verify.how')}>
            <Text variant="bodySm" tone="muted">
              {t('public.verify.howBody')}
            </Text>
          </Section>
          <Section title={t('public.verify.proof')}>
            <View className="gap-3">
              <ProofField label={t('public.verify.algorithm')} value={data.algorithmVersion} />
              <ProofField label={t('public.verify.commitment')} value={data.seedCommitment} />
              <ProofField label={t('public.verify.seed')} value={data.serverSeed} />
              <ProofField label={t('public.verify.entropyLabel')} value={data.entropy} />
              <ProofField label={t('public.verify.entryHash')} value={data.entryListHash} />
              <ProofField label={t('public.verify.entryCount')} value={String(data.entryCount)} />
            </View>
          </Section>
          <Section title={t('public.draw.results')}>
            <DrawResults results={data.winners} tiers={[]} />
          </Section>
        </View>
      ) : null}
    </Screen>
  );
}
