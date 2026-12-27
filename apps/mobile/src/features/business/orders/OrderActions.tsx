import { Button, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type OrderAction, type OrderSummaryDto } from '../data/gateways/orders';
import { businessActions, type OrderActionView } from './order-actions';

export interface OrderActionsProps {
  readonly order: Pick<
    OrderSummaryDto,
    'status' | 'fulfilmentMethod' | 'paymentMode' | 'paymentStatus'
  >;
  /** The member may update orders (`order.manage`). */
  readonly allowed: boolean;
  /** The action being sent, which shows a spinner. */
  readonly busy: OrderAction | null;
  readonly onAction: (view: OrderActionView) => void;
}

const VARIANTS = {
  primary: 'primary',
  secondary: 'outline',
  destructive: 'ghost',
} as const;

/**
 * The buttons for an order's next steps, by status and fulfilment method (`businessActions`).
 * Closed orders say there is nothing left to do.
 */
export function OrderActions({ order, allowed, busy, onAction }: OrderActionsProps) {
  const { t } = useTranslation();
  const actions = businessActions(order);
  if (!allowed) {
    return (
      <Text variant="bodySm" tone="muted">
        {t('business.orders.notAllowed')}
      </Text>
    );
  }
  if (actions.length === 0) {
    return (
      <Text variant="bodySm" tone="muted" testID="order-actions-none">
        {t('business.orders.noActions')}
      </Text>
    );
  }
  return (
    <View className="gap-2" testID="order-actions">
      {actions.map((view) => {
        // A pickup is handed over at the counter; everything else is delivered.
        const label =
          view.action === 'deliver' && order.fulfilmentMethod === 'pickup'
            ? t('business.orders.actions.handOver')
            : t(`business.orders.actions.${view.action}`);
        return (
          <View key={view.action} className="gap-1">
            <Button
              label={label}
              variant={VARIANTS[view.emphasis]}
              fullWidth
              disabled={view.blockedBy !== null || (busy !== null && busy !== view.action)}
              loading={busy === view.action}
              onPress={() => {
                onAction(view);
              }}
              testID={`order-action-${view.action}`}
            />
            {view.blockedBy === null ? null : (
              <Text variant="caption" tone="warning">
                {t(`business.orders.blocked.${view.blockedBy}`)}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}
