import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Badge,
  Button,
  Card,
  Image,
  ListItem,
  Money,
  SectionHeader,
  Text,
  useTheme,
} from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type OrderDetail, type ReturnStatus } from '../data/purchases';
import { useFormatters } from '../shared/use-formatters';
import { deliveredBy, ORDER_STATUS_KEYS, orderTone } from './order-steps';
import { OrderStatusTimeline } from './OrderStatusTimeline';

const RETURN_STATUS_KEYS = {
  requested: 'customer.orders.returnStatus.requested',
  approved: 'customer.orders.returnStatus.approved',
  rejected: 'customer.orders.returnStatus.rejected',
  completed: 'customer.orders.returnStatus.completed',
} as const satisfies Record<ReturnStatus, string>;

export interface OrderDetailViewProps {
  readonly order: OrderDetail;
  readonly canCancel: boolean;
  readonly canReturn: boolean;
  readonly cancelling: boolean;
  readonly onCancel: () => void;
  readonly onRequestReturn: () => void;
  readonly onOpenTracking: (url: string) => void;
  readonly onOpenInvoice: (invoiceId: string) => void;
  readonly onOpenBusiness: () => void;
}

/** Live tracking of one order: status, who delivers it, proof of delivery, items and returns. */
export function OrderDetailView({
  order,
  canCancel,
  canReturn,
  cancelling,
  onCancel,
  onRequestReturn,
  onOpenTracking,
  onOpenInvoice,
  onOpenBusiness,
}: OrderDetailViewProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const fmt = useFormatters();
  const by = deliveredBy(order);
  const fulfilment = order.fulfilment;
  const byText =
    by.kind === 'pickup'
      ? t('customer.orders.by.pickup')
      : by.kind === 'business'
        ? t('customer.orders.by.business', { business: order.businessName })
        : by.name === null
          ? t('customer.orders.by.courierUnnamed')
          : t('customer.orders.by.courier', { courier: by.name });

  return (
    <View className="gap-5" testID="order-detail">
      <Card variant="outline" padding="md">
        <View className="gap-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text variant="h4" className="flex-1" numberOfLines={1}>
              {t('customer.orders.number', { number: order.number })}
            </Text>
            <Badge label={t(ORDER_STATUS_KEYS[order.status])} tone={orderTone(order.status)} size="sm" />
          </View>
          <Text variant="bodySm" tone="muted">
            {t('customer.orders.placedOn', { date: fmt.dateTime(order.placedAt) })}
          </Text>
          <View className="flex-row items-center gap-2">
            <Ionicons
              name={by.kind === 'pickup' ? 'storefront-outline' : 'bicycle-outline'}
              size={18}
              color={theme.colors.primary}
            />
            <Text variant="label" className="flex-1">
              {byText}
            </Text>
          </View>
        </View>
      </Card>

      {fulfilment.otpExpiresAt !== null && order.status === 'out_for_delivery' ? (
        <Card variant="filled" padding="md">
          <View accessible accessibilityRole="alert" className="gap-1">
            <Text variant="label">{t('customer.orders.otpTitle')}</Text>
            <Text variant="bodySm" tone="muted">
              {t('customer.orders.otpBody')}
            </Text>
          </View>
        </Card>
      ) : null}

      <View className="gap-3">
        <SectionHeader title={t('customer.orders.progress')} />
        <OrderStatusTimeline order={order} />
        {order.cancelReason !== null ? (
          <Text variant="bodySm" tone="danger">
            {t('customer.orders.cancelReason', { reason: order.cancelReason })}
          </Text>
        ) : null}
      </View>

      {fulfilment.trackingNumber !== null ? (
        <ListItem
          title={t('customer.orders.tracking', { number: fulfilment.trackingNumber })}
          subtitle={fulfilment.courierName ?? undefined}
          chevron={fulfilment.trackingUrl !== null}
          onPress={
            fulfilment.trackingUrl === null
              ? undefined
              : () => {
                  if (fulfilment.trackingUrl !== null) onOpenTracking(fulfilment.trackingUrl);
                }
          }
        />
      ) : null}

      {fulfilment.proof !== null ? (
        <View className="gap-2" testID="order-proof">
          <SectionHeader title={t('customer.orders.proof')} />
          {fulfilment.proof.type === 'photo' && fulfilment.proof.photoUrl !== null ? (
            <Image
              source={fulfilment.proof.photoUrl}
              aspectRatio={4 / 3}
              className="w-full"
              radius={12}
              accessibilityLabel={t('customer.orders.proofPhoto')}
            />
          ) : (
            <Text tone="muted">
              {t('customer.orders.proofOtp', { date: fmt.dateTime(fulfilment.proof.capturedAt) })}
            </Text>
          )}
        </View>
      ) : null}

      <View className="gap-1">
        <SectionHeader title={t('customer.orders.items')} />
        {order.lines.map((line) => (
          <ListItem
            key={line.id}
            title={line.variantName === null ? line.name : `${line.name} · ${line.variantName}`}
            subtitle={t('customer.orders.lineQuantity', {
              quantity: line.quantity,
              unit: line.unit,
              price: fmt.money(line.unitPrice),
            })}
            trailing={<Money value={line.total} locale={fmt.locale} variant="label" />}
            chevron={false}
            divider
          />
        ))}
        <View className="gap-1 pt-2">
          <TotalRow label={t('customer.orders.subtotal')} value={fmt.money(order.subtotal)} />
          {order.discount.amount !== '0' ? (
            <TotalRow label={t('customer.orders.discount')} value={`-${fmt.money(order.discount)}`} />
          ) : null}
          <TotalRow label={t('customer.orders.tax')} value={fmt.money(order.tax)} />
          {order.deliveryFee.amount !== '0' ? (
            <TotalRow label={t('customer.orders.deliveryFee')} value={fmt.money(order.deliveryFee)} />
          ) : null}
          <TotalRow label={t('customer.orders.total')} value={fmt.money(order.total)} strong />
          {order.refunded.amount !== '0' ? (
            <TotalRow label={t('customer.orders.refunded')} value={fmt.money(order.refunded)} />
          ) : null}
        </View>
      </View>

      {order.deliveryAddress !== null ? (
        <View className="gap-1">
          <SectionHeader title={t('customer.orders.deliverTo')} />
          <Text>{order.deliveryAddress.name}</Text>
          <Text tone="muted">
            {[order.deliveryAddress.line1, order.deliveryAddress.line2, order.deliveryAddress.landmark]
              .filter((part): part is string => part !== null && part !== '')
              .join(', ')}
          </Text>
          <Text tone="muted">{`${order.deliveryAddress.city} ${order.deliveryAddress.pincode}`}</Text>
          {order.deliverySlot !== null ? (
            <Text variant="bodySm">
              {t('customer.orders.slot', {
                date: fmt.calendarDate(order.deliverySlot.date),
                start: fmt.timeOfDay(order.deliverySlot.start),
                end: fmt.timeOfDay(order.deliverySlot.end),
              })}
            </Text>
          ) : null}
        </View>
      ) : null}

      {order.returns.length > 0 ? (
        <View className="gap-1">
          <SectionHeader title={t('customer.orders.returns')} />
          {order.returns.map((request) => (
            <ListItem
              key={request.id}
              title={request.reason}
              subtitle={request.decisionNote ?? fmt.dateTime(request.requestedAt)}
              trailing={<Badge label={t(RETURN_STATUS_KEYS[request.status])} size="sm" />}
              chevron={false}
              divider
            />
          ))}
        </View>
      ) : null}

      <View className="gap-2">
        {order.invoiceId !== null ? (
          <Button
            variant="outline"
            label={t('customer.orders.viewInvoice')}
            onPress={() => {
              if (order.invoiceId !== null) onOpenInvoice(order.invoiceId);
            }}
            fullWidth
          />
        ) : null}
        <Button variant="ghost" label={t('customer.orders.visitBusiness', { business: order.businessName })} onPress={onOpenBusiness} fullWidth />
        {canReturn ? (
          <Button variant="secondary" label={t('customer.orders.requestReturn')} onPress={onRequestReturn} fullWidth />
        ) : null}
        {canCancel ? (
          <Button
            variant="destructive"
            label={t('customer.orders.cancel')}
            loading={cancelling}
            onPress={onCancel}
            fullWidth
            testID="order-cancel"
          />
        ) : null}
      </View>
    </View>
  );
}

function TotalRow({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <View className="flex-row justify-between">
      <Text variant={strong ? 'body' : 'bodySm'} weight={strong ? 'bold' : 'regular'} tone={strong ? 'default' : 'muted'}>
        {label}
      </Text>
      <Text variant={strong ? 'body' : 'bodySm'} weight={strong ? 'bold' : 'regular'}>
        {value}
      </Text>
    </View>
  );
}
