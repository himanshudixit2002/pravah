import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, cn, Money, PressableScale, Text, tw, useTheme, type BadgeTone } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type InvoiceStatus } from '../data/purchases';
import { type Formatters } from '../shared/use-formatters';
import { deliveredBy, ORDER_STATUS_KEYS, orderTone } from './order-steps';
import { type PurchaseEntry } from './timeline';

export const INVOICE_STATUS_KEYS = {
  issued: 'customer.invoices.status.issued',
  partially_paid: 'customer.invoices.status.partially_paid',
  paid: 'customer.invoices.status.paid',
  overdue: 'customer.invoices.status.overdue',
  void: 'customer.invoices.status.void',
} as const satisfies Record<InvoiceStatus, string>;

export function invoiceTone(status: InvoiceStatus): BadgeTone {
  switch (status) {
    case 'paid':
      return 'success';
    case 'partially_paid':
    case 'issued':
      return 'info';
    case 'overdue':
      return 'warning';
    case 'void':
      return 'neutral';
  }
}

/** A row of the purchases timeline: who sold it, what it is, how it is being delivered. */
export function PurchaseRow({
  entry,
  fmt,
  onPress,
}: {
  readonly entry: PurchaseEntry;
  readonly fmt: Formatters;
  readonly onPress: () => void;
}) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const isOrder = entry.kind === 'order';
  const business = isOrder ? entry.order.businessName : entry.invoice.businessName;
  const total = isOrder ? entry.order.total : entry.invoice.total;
  let detail: string;
  let badge: { readonly label: string; readonly tone: BadgeTone };
  if (entry.kind === 'order') {
    const by = deliveredBy(entry.order);
    detail = [
      t('customer.orders.number', { number: entry.order.number }),
      by.kind === 'pickup'
        ? t('customer.orders.by.pickup')
        : by.kind === 'business'
          ? t('customer.orders.by.business', { business })
          : by.name === null
            ? t('customer.orders.by.courierUnnamed')
            : t('customer.orders.by.courier', { courier: by.name }),
    ].join(' · ');
    badge = { label: t(ORDER_STATUS_KEYS[entry.order.status]), tone: orderTone(entry.order.status) };
  } else {
    detail = t('customer.invoices.number', { number: entry.invoice.number });
    badge = {
      label: t(INVOICE_STATUS_KEYS[entry.invoice.status]),
      tone: invoiceTone(entry.invoice.status),
    };
  }
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${business}, ${detail}, ${badge.label}`}
      className={cn('flex-row items-center gap-3 border-b py-3', tw.border)}
      testID={entry.id}
    >
      <View className={cn('h-10 w-10 items-center justify-center rounded-xl', tw.secondary)}>
        <Ionicons
          name={isOrder ? 'bag-handle-outline' : 'receipt-outline'}
          size={20}
          color={theme.colors.secondaryForeground}
        />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="label" numberOfLines={1}>
          {business}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={2}>
          {`${detail} · ${fmt.date(entry.at)}`}
        </Text>
      </View>
      <View className="items-end gap-1">
        <Money value={total} locale={fmt.locale} variant="label" />
        <Badge label={badge.label} tone={badge.tone} size="sm" />
      </View>
    </PressableScale>
  );
}
