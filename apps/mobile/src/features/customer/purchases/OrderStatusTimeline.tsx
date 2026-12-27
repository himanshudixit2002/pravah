import { Timeline } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { useFormatters } from '../shared/use-formatters';
import { orderSteps, type OrderForSteps, type OrderStepKey } from './order-steps';

const STEP_KEYS = {
  placed: 'customer.orders.steps.placed',
  confirmed: 'customer.orders.steps.confirmed',
  packed: 'customer.orders.steps.packed',
  readyForPickup: 'customer.orders.steps.readyForPickup',
  shipped: 'customer.orders.steps.shipped',
  outForDelivery: 'customer.orders.steps.outForDelivery',
  delivered: 'customer.orders.steps.delivered',
  pickedUp: 'customer.orders.steps.pickedUp',
  cancelled: 'customer.orders.steps.cancelled',
  returned: 'customer.orders.steps.returned',
} as const satisfies Record<OrderStepKey, string>;

/** The order's live progress, step by step, in the order's fulfilment method. */
export function OrderStatusTimeline({ order }: { readonly order: OrderForSteps }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  return (
    <Timeline
      testID="order-timeline"
      items={orderSteps(order, (key) => t(STEP_KEYS[key]), (iso) => fmt.dateTime(iso))}
      statusLabels={{
        done: t('customer.timeline.done'),
        active: t('customer.timeline.active'),
        pending: t('customer.timeline.pending'),
        error: t('customer.timeline.error'),
      }}
    />
  );
}
