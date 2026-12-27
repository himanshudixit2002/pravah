import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, cn, ConfettiBurst, Money, Text, tw, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type ClaimDetail, type GrantedReward } from '../data/rewards';
import { type IconName } from '../shared/components/ShortcutGrid';
import { useFormatters } from '../shared/use-formatters';
import { claimOutcome, type ClaimOutcome } from './claim-status';
import { RewardList, type RewardAction } from './RewardList';

const HEADLINE_KEYS = {
  rewarded: 'customer.claimResult.rewardedTitle',
  approved: 'customer.claimResult.approvedTitle',
  pending: 'customer.claimResult.pendingTitle',
  rejected: 'customer.claimResult.rejectedTitle',
} as const satisfies Record<ClaimOutcome, string>;

const BODY_KEYS = {
  rewarded: 'customer.claimResult.rewardedBody',
  approved: 'customer.claimResult.approvedBody',
  pending: 'customer.claimResult.pendingBody',
  rejected: 'customer.claimResult.rejectedBody',
} as const satisfies Record<ClaimOutcome, string>;

const ICONS: Record<ClaimOutcome, IconName> = {
  rewarded: 'gift',
  approved: 'checkmark-circle',
  pending: 'time',
  rejected: 'close-circle',
};

export interface ClaimResultContentProps {
  readonly claim: ClaimDetail;
  readonly onRewardAction: (reward: GrantedReward, action: RewardAction) => void;
  readonly onViewClaim: () => void;
  readonly onDone: () => void;
}

/**
 * What a submitted claim earned: a celebration with the rewards and their next steps, a pending
 * notice while the business reviews it, or the rejection with its reason (always shown).
 */
export function ClaimResultContent({
  claim,
  onRewardAction,
  onViewClaim,
  onDone,
}: ClaimResultContentProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const outcome = claimOutcome(claim);
  const iconColor = {
    rewarded: theme.colors.accent,
    approved: theme.colors.success,
    pending: theme.colors.warning,
    rejected: theme.colors.destructive,
  }[outcome];

  return (
    <View className="gap-5" testID="claim-result">
      {outcome === 'rewarded' ? <ConfettiBurst burstKey={1} /> : null}
      <View className="items-center gap-2" accessible accessibilityRole="summary">
        <Ionicons name={ICONS[outcome]} size={48} color={iconColor} />
        <Text variant="h3" align="center" accessibilityRole="header">
          {t(HEADLINE_KEYS[outcome])}
        </Text>
        <Text tone="muted" align="center">
          {t(BODY_KEYS[outcome], { business: claim.businessName })}
        </Text>
      </View>

      {outcome === 'rejected' ? (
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

      {outcome === 'rewarded' ? (
        <RewardList rewards={claim.rewards} onAction={onRewardAction} animated />
      ) : null}

      <View className="flex-row flex-wrap justify-center gap-x-4 gap-y-1">
        {claim.invoiceNumber !== null ? (
          <Text variant="caption" tone="muted">
            {t('customer.claims.invoiceNumber', { number: claim.invoiceNumber })}
          </Text>
        ) : null}
        {claim.amount !== null ? (
          <Money value={claim.amount} locale={fmt.locale} variant="caption" tone="muted" weight="regular" />
        ) : null}
      </View>

      <View className="gap-2">
        <Button label={t('common.done')} onPress={onDone} fullWidth testID="claim-result-done" />
        <Button
          label={t('customer.claimResult.viewClaim')}
          variant="ghost"
          onPress={onViewClaim}
          fullWidth
        />
      </View>
    </View>
  );
}
