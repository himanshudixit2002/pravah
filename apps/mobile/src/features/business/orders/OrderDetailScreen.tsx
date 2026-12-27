import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Badge,
  Button,
  Card,
  Divider,
  Money,
  SectionHeader,
  Text,
  TextArea,
  Timeline,
  useTheme,
  useToast,
} from '@pravah/ui-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { type OrderDetailDto } from '../data/gateways/orders';
import { formatDateTime, quantityLabel, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { type OrderActionView } from './order-actions';
import { OrderActions } from './OrderActions';
import { STATUS_TONES } from './OrdersBoardScreen';
import { TransitionSheet } from './TransitionSheet';
import { useAddOrderNote, useLiveOrders, useOrder } from './use-orders';

/**
 * One order: customer and delivery details, lines and total, fulfilment (assignee, courier,
 * tracking, proof), the timeline, the next steps and notes. Live through Realtime.
 */
export function OrderDetailScreen({ orderId }: { readonly orderId: string }) {
  const { t } = useTranslation();
  const back = useBack();
  const { orders } = useBusinessServices();
  useLiveOrders();
  const order = useOrder(orderId);
  return (
    <Screen
      title={order.data === undefined ? t('business.orders.detailTitle') : `#${order.data.number}`}
      onBack={back}
      edges={['top', 'bottom']}
      state={
        orders === null
          ? { status: 'ready' }
          : order.isPending
            ? { status: 'loading' }
            : order.isError
              ? { status: 'error', error: order.error, onRetry: () => void order.refetch() }
              : { status: 'ready' }
      }
      testID="order-detail-screen"
    >
      {orders === null ? (
        <UnavailableNotice description={t('business.unavailable.orders')} />
      ) : order.data === undefined ? null : (
        <OrderBody order={order.data} />
      )}
    </Screen>
  );
}

function OrderBody({ order }: { readonly order: OrderDetailDto }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const router = useRouter();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { timezone, can } = useBusinessSession();
  const addNote = useAddOrderNote(order.id);
  const [step, setStep] = useState<OrderActionView | null>(null);
  const [note, setNote] = useState('');

  const takeStep = (view: OrderActionView) => {
    if (view.input === 'proof') {
      router.push({ pathname: '/manage/orders/[orderId]/proof', params: { orderId: order.id } });
      return;
    }
    setStep(view);
  };

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <Badge
          label={t(`business.orders.status.${order.status}`)}
          tone={STATUS_TONES[order.status]}
        />
        <Badge label={t(`business.orders.methods.${order.fulfilmentMethod}`)} tone="neutral" />
        <Badge label={t(`business.orders.payment.${order.paymentStatus}`)} tone="neutral" />
      </View>
      <Card variant="outline" padding="md">
        <View className="gap-2">
          <Text variant="h4">{order.customerName}</Text>
          {order.deliveryAddress === null ? null : (
            <Text variant="bodySm">{order.deliveryAddress}</Text>
          )}
          {order.deliverySlot === null ? null : (
            <Text variant="caption" tone="muted">
              {t('business.orders.slot', { slot: order.deliverySlot })}
            </Text>
          )}
          {order.customerPhone === null ? null : (
            <Button
              size="sm"
              variant="outline"
              label={t('business.orders.call', { phone: order.customerPhone })}
              leftIcon={<Ionicons name="call-outline" size={16} color={theme.colors.foreground} />}
              onPress={() => void Linking.openURL(`tel:${order.customerPhone ?? ''}`)}
            />
          )}
        </View>
      </Card>
      <Card variant="outline" padding="md">
        <View className="gap-2">
          {order.lines.map((line) => (
            <View key={line.id} className="flex-row justify-between gap-3">
              <Text variant="bodySm" className="flex-1">
                {`${line.name} · ${quantityLabel(line.quantity, line.unit)}`}
              </Text>
              <Money value={line.total} locale={locale} variant="bodySm" />
            </View>
          ))}
          <Divider />
          <View className="flex-row justify-between">
            <Text variant="h4">{t('business.cart.total')}</Text>
            <Money value={order.total} locale={locale} variant="h4" />
          </View>
        </View>
      </Card>
      {order.fulfilment.courierName === null && order.fulfilment.assigneeName === null ? null : (
        <Card variant="filled" padding="md">
          <View className="gap-1">
            {order.fulfilment.assigneeName === null ? null : (
              <Text variant="bodySm">
                {t('business.orders.assignedTo', { name: order.fulfilment.assigneeName })}
              </Text>
            )}
            {order.fulfilment.courierName === null ? null : (
              <Text variant="bodySm">
                {t('business.orders.courierLine', {
                  courier: order.fulfilment.courierName,
                  tracking: order.fulfilment.trackingNumber ?? '—',
                })}
              </Text>
            )}
            {order.fulfilment.trackingUrl === null ? null : (
              <Button
                size="sm"
                variant="link"
                label={t('business.orders.track')}
                onPress={() => void Linking.openURL(order.fulfilment.trackingUrl ?? '')}
              />
            )}
          </View>
        </Card>
      )}
      <SectionHeader title={t('business.orders.nextSteps')} />
      <OrderActions order={order} allowed={can('order.manage')} busy={null} onAction={takeStep} />
      <SectionHeader title={t('business.orders.timeline')} />
      <Timeline
        items={order.timeline.map((entry, index) => ({
          id: entry.id,
          title:
            entry.status === null
              ? t(`business.orders.timelineKinds.${entry.kind}`)
              : t(`business.orders.status.${entry.status}`),
          description: entry.note ?? undefined,
          time: formatDateTime(entry.at, locale, timezone),
          status: index === order.timeline.length - 1 ? 'active' : 'done',
        }))}
      />
      {can('order.manage') ? (
        <View className="gap-2">
          <TextArea
            label={t('business.orders.addNote')}
            value={note}
            onChangeText={setNote}
            maxLength={500}
          />
          <Button
            variant="outline"
            label={t('business.orders.saveNote')}
            loading={addNote.isPending}
            disabled={note.trim() === ''}
            onPress={() => {
              addNote.mutate(note.trim(), {
                onSuccess: () => {
                  setNote('');
                  toast.show({ title: t('business.orders.noteSaved'), tone: 'success' });
                },
              });
            }}
          />
          {addNote.isError ? (
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              {describeError(addNote.error).message}
            </Text>
          ) : null}
        </View>
      ) : null}
      <TransitionSheet
        orderId={order.id}
        view={step}
        onClose={() => {
          setStep(null);
        }}
        onDone={() => {
          container.haptics.play('actionConfirmed');
          toast.show({ title: t('business.orders.updated'), tone: 'success' });
          setStep(null);
        }}
      />
    </View>
  );
}
