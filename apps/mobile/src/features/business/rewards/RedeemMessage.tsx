import Ionicons from '@expo/vector-icons/Ionicons';
import { Card, Text, useTheme } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type RedeemView } from './redeem-result';

export interface RedeemMessageProps {
  readonly view: RedeemView;
  /** Title for an accepted code ("Voucher redeemed", "Code applied"). */
  readonly acceptedTitle: string;
  readonly testID?: string | undefined;
}

const ICONS = {
  success: 'checkmark-circle',
  warning: 'alert-circle',
  danger: 'close-circle',
} as const;

/** The outcome of a code or voucher in words the cashier can repeat to the customer. */
export function RedeemMessage({ view, acceptedTitle, testID }: RedeemMessageProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const color =
    view.tone === 'success'
      ? theme.colors.success
      : view.tone === 'warning'
        ? theme.colors.warning
        : theme.colors.destructive;
  const title =
    view.status === 'accepted'
      ? acceptedTitle
      : view.status === 'rejected'
        ? t('business.redeem.rejectedTitle')
        : t('business.redeem.failedTitle');
  return (
    <Card variant="outline" padding="md" testID={testID}>
      <View
        className="flex-row items-start gap-3"
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
      >
        <Ionicons name={ICONS[view.tone]} size={28} color={color} />
        <View className="flex-1 gap-1">
          <Text variant="h4">{title}</Text>
          {view.reasonKey === null ? null : (
            <Text variant="bodySm" tone="muted">
              {view.reasonKey === 'minSpend'
                ? t('business.redeem.reasons.minSpend', { amount: view.params.amount ?? '' })
                : t(`business.redeem.reasons.${view.reasonKey}`)}
            </Text>
          )}
        </View>
      </View>
    </Card>
  );
}
