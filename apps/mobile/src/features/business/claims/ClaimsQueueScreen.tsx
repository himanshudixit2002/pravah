import { Badge, Button, ListItem, Text } from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { formatDateTime, formatMoney, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { RISK_TONES, riskLevel } from './claim-model';
import { useClaimsQueue, useLiveClaims } from './use-claims';

/**
 * The claims review queue: claims with external invoices or a high risk score wait here for a
 * person. Live through Realtime; each opens its evidence and the approve/reject decision.
 */
export function ClaimsQueueScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const router = useRouter();
  const locale = useLocale();
  const { rewards } = useBusinessServices();
  const { timezone, can } = useBusinessSession();
  useLiveClaims();
  const queue = useClaimsQueue();
  const claims = queue.data?.pages.flatMap((page) => page.items) ?? [];

  const state =
    rewards === null || !can('claim.review')
      ? ({ status: 'ready' } as const)
      : queue.isPending
        ? ({ status: 'loading' } as const)
        : queue.isError
          ? ({ status: 'error', error: queue.error, onRetry: () => void queue.refetch() } as const)
          : claims.length === 0
            ? ({
                status: 'empty',
                title: t('business.claims.emptyTitle'),
                description: t('business.claims.emptyDescription'),
              } as const)
            : ({ status: 'ready' } as const);

  return (
    <Screen
      title={t('business.claims.title')}
      subtitle={t('business.claims.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={state}
      refreshing={queue.isRefetching}
      onRefresh={rewards === null ? undefined : () => void queue.refetch()}
      testID="claims-screen"
    >
      {rewards === null ? (
        <UnavailableNotice
          description={t('business.unavailable.rewards')}
          testID="claims-unavailable"
        />
      ) : null}
      {can('claim.review') ? null : (
        <UnavailableNotice description={t('business.claims.notAllowed')} />
      )}
      <View accessibilityRole="list">
        {claims.map((claim, index) => {
          const level = riskLevel(claim.riskScore);
          return (
            <ListItem
              key={claim.id}
              title={claim.customerName}
              subtitle={t('business.claims.rowSubtitle', {
                invoice: claim.invoiceNumber ?? t('business.claims.noNumber'),
                amount:
                  claim.invoiceAmount === null ? '—' : formatMoney(claim.invoiceAmount, locale),
                time: formatDateTime(claim.submittedAt, locale, timezone),
              })}
              trailing={
                <Badge
                  label={t(`business.claims.risk.${level}`, { score: claim.riskScore })}
                  tone={RISK_TONES[level]}
                  size="sm"
                />
              }
              divider={index < claims.length - 1}
              onPress={() => {
                router.push({
                  pathname: '/manage/claims/[claimId]',
                  params: { claimId: claim.id },
                });
              }}
            />
          );
        })}
      </View>
      {queue.hasNextPage ? (
        <Button
          variant="ghost"
          label={t('business.claims.loadMore')}
          loading={queue.isFetchingNextPage}
          onPress={() => void queue.fetchNextPage()}
        />
      ) : null}
      {rewards !== null && claims.length > 0 ? (
        <Text variant="caption" tone="muted">
          {t('business.claims.liveNote')}
        </Text>
      ) : null}
    </Screen>
  );
}
