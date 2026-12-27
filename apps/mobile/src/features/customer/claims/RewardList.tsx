import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, Card, Stagger, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type GrantedReward, type RewardKind } from '../data/rewards';
import { type IconName } from '../shared/components/ShortcutGrid';
import { sortRewards } from './claim-status';

const REWARD_ICONS: Record<RewardKind, IconName> = {
  voucher: 'pricetag',
  coupon: 'pricetags',
  draw_entries: 'ticket',
  points: 'star',
  points_multiplier: 'flash',
  instant_win_play: 'gift',
  tier_upgrade: 'ribbon',
  discount: 'cut',
  free_item: 'fast-food',
  free_delivery: 'bicycle',
};

/** The action a reward offers, if it has a screen of its own. */
export type RewardAction = 'play' | 'voucher' | 'draw';

export function rewardAction(reward: GrantedReward): RewardAction | null {
  if (reward.kind === 'instant_win_play' && reward.playId !== null) return 'play';
  if ((reward.kind === 'voucher' || reward.kind === 'coupon') && reward.voucherId !== null) {
    return 'voucher';
  }
  if (reward.kind === 'draw_entries' && reward.drawId !== null) return 'draw';
  return null;
}

const ACTION_KEYS = {
  play: 'customer.claimResult.play',
  voucher: 'customer.claimResult.viewVoucher',
  draw: 'customer.claimResult.viewDraw',
} as const satisfies Record<RewardAction, string>;

export interface RewardListProps {
  readonly rewards: readonly GrantedReward[];
  readonly onAction: (reward: GrantedReward, action: RewardAction) => void;
  /** Entrance stagger (the result sheet); detail screens show the list still. */
  readonly animated?: boolean;
}

/** Earned rewards, each with its next step: play the scratch card, open the voucher or the draw. */
export function RewardList({ rewards, onAction, animated = false }: RewardListProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const rows = sortRewards(rewards).map((reward) => {
    const action = rewardAction(reward);
    return (
      <Card key={reward.id} variant="filled" padding="md" testID={`reward-${reward.kind}`}>
        <View className="flex-row items-center gap-3">
          <Ionicons name={REWARD_ICONS[reward.kind]} size={24} color={theme.colors.primary} />
          <Text variant="body" weight="semibold" className="flex-1">
            {reward.title}
          </Text>
          {action === null ? null : (
            <Button
              size="sm"
              variant={action === 'play' ? 'accent' : 'secondary'}
              label={t(ACTION_KEYS[action])}
              accessibilityHint={reward.title}
              onPress={() => {
                onAction(reward, action);
              }}
            />
          )}
        </View>
      </Card>
    );
  });
  return animated ? (
    <Stagger style={{ gap: 8 }}>{rows}</Stagger>
  ) : (
    <View className="gap-2">{rows}</View>
  );
}
