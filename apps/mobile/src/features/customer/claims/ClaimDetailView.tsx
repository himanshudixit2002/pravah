import { Card, cn, ListItem, SectionHeader, Text, Timeline, tw } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type ClaimDetail, type ClaimMethod, type GrantedReward } from '../data/rewards';
import { useFormatters } from '../shared/use-formatters';
import { claimSteps } from './claim-status';
import { ClaimStatusBadge } from './ClaimRow';
import { RewardList, type RewardAction } from './RewardList';

const METHOD_KEYS = {
  invoice_qr: 'customer.claims.method.invoice_qr',
  invoice_number: 'customer.claims.method.invoice_number',
  external_upload: 'customer.claims.method.external_upload',
} as const satisfies Record<ClaimMethod, string>;

export interface ClaimDetailViewProps {
  readonly claim: ClaimDetail;
  readonly onRewardAction: (reward: GrantedReward, action: RewardAction) => void;
}

/** A claim's live status, its review timeline, the bill it was for and what it earned. */
export function ClaimDetailView({ claim, onRewardAction }: ClaimDetailViewProps) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const steps = claimSteps(
    claim,
    {
      submitted: t('customer.claims.steps.submitted'),
      review: t('customer.claims.steps.review'),
      approved: t('customer.claims.steps.approved'),
      rejected: t('customer.claims.steps.rejected'),
    },
    (iso) => fmt.dateTime(iso),
  );

  return (
    <View className="gap-5" testID="claim-detail">
      <Card variant="outline" padding="md">
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="h4" className="flex-1" numberOfLines={2}>
              {claim.businessName}
            </Text>
            <ClaimStatusBadge status={claim.status} />
          </View>
          <Text variant="bodySm" tone="muted">
            {t('customer.claims.submittedOn', { date: fmt.dateTime(claim.submittedAt) })}
          </Text>
        </View>
      </Card>

      {claim.status === 'rejected' ? (
        <View
          accessible
          accessibilityRole="alert"
          className={cn('gap-1 rounded-xl border p-3', tw.borderDestructive)}
        >
          <Text variant="label" tone="danger">
            {t('customer.claimResult.reason')}
          </Text>
          <Text>{claim.rejectionReason ?? t('customer.claimResult.noReason')}</Text>
        </View>
      ) : null}

      <View className="gap-3">
        <SectionHeader title={t('customer.claims.progress')} />
        <Timeline
          items={steps}
          statusLabels={{
            done: t('customer.timeline.done'),
            active: t('customer.timeline.active'),
            pending: t('customer.timeline.pending'),
            error: t('customer.timeline.error'),
          }}
        />
      </View>

      {claim.rewards.length > 0 ? (
        <View className="gap-3">
          <SectionHeader title={t('customer.claims.rewards')} />
          <RewardList rewards={claim.rewards} onAction={onRewardAction} />
        </View>
      ) : null}

      <View className="gap-1">
        <SectionHeader title={t('customer.claims.bill')} />
        <ListItem title={t(METHOD_KEYS[claim.method])} subtitle={t('customer.claims.methodLabel')} chevron={false} divider />
        {claim.invoiceNumber !== null ? (
          <ListItem title={claim.invoiceNumber} subtitle={t('customer.claims.invoiceLabel')} chevron={false} divider />
        ) : null}
        {claim.amount !== null ? (
          <ListItem title={fmt.money(claim.amount)} subtitle={t('customer.claims.amountLabel')} chevron={false} divider />
        ) : null}
        {claim.invoiceDate !== null ? (
          <ListItem
            title={fmt.calendarDate(claim.invoiceDate)}
            subtitle={t('customer.claims.dateLabel')}
            chevron={false}
            divider
          />
        ) : null}
        {claim.evidenceCount > 0 ? (
          <ListItem
            title={t('customer.claims.evidence', { n: claim.evidenceCount })}
            chevron={false}
          />
        ) : null}
      </View>
    </View>
  );
}
