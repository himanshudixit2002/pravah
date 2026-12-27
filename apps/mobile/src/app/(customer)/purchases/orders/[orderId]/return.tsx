import { Button, Checkbox, Text, TextArea, useToast } from '@pravah/ui-native';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { DetailSkeleton } from '@/components/Skeletons';
import { useBack } from '@/hooks/useBack';
import { canRequestReturn } from '@/features/customer/purchases/order-steps';
import { useOrder, useRequestReturn } from '@/features/customer/purchases/use-purchases';
import { InlineError } from '@/features/customer/shared/components/InlineError';
import { useScreenStateOf } from '@/features/customer/shared/screen-state';
import { useCustomerErrorMessage } from '@/features/customer/shared/use-customer-error';
import { useFormatters } from '@/features/customer/shared/use-formatters';
import { useNow } from '@/features/customer/shared/use-now';

const REASON_MAX = 500;

/** Ask for a return of delivered items within the business's return window. */
export default function ReturnRequestScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const toast = useToast();
  const fmt = useFormatters();
  const nowMs = useNow();
  const describe = useCustomerErrorMessage();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const order = useOrder(orderId);
  const request = useRequestReturn();
  const stateOf = useScreenStateOf();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState('');
  const data = order.query.data;
  const allowed = data !== undefined && canRequestReturn(data, nowMs);

  return (
    <Screen
      title={t('customer.orders.returnTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={stateOf(order.query, {
        available: order.available,
        unavailableDescription: t('customer.unavailable.order'),
        skeleton: <DetailSkeleton />,
      })}
      testID="return-screen"
    >
      {data && !allowed ? <Text tone="muted">{t('customer.orders.returnClosed')}</Text> : null}
      {data && allowed ? (
        <>
          {data.returnDeadline !== null ? (
            <Text variant="bodySm" tone="muted">
              {t('customer.orders.returnBy', { date: fmt.dateTime(data.returnDeadline) })}
            </Text>
          ) : null}
          <View className="gap-2">
            <Text variant="label">{t('customer.orders.returnItems')}</Text>
            {data.lines.map((line) => (
              <Checkbox
                key={line.id}
                checked={selected.has(line.id)}
                onChange={(checked) => {
                  setSelected((current) => {
                    const next = new Set(current);
                    if (checked) next.add(line.id);
                    else next.delete(line.id);
                    return next;
                  });
                }}
                label={line.variantName === null ? line.name : `${line.name} · ${line.variantName}`}
                description={t('customer.orders.lineQuantity', {
                  quantity: line.quantity,
                  unit: line.unit,
                  price: fmt.money(line.unitPrice),
                })}
              />
            ))}
          </View>
          <TextArea
            label={t('customer.orders.returnReason')}
            placeholder={t('customer.orders.returnReasonPlaceholder')}
            value={reason}
            onChangeText={setReason}
            maxLength={REASON_MAX}
            minRows={3}
          />
          <InlineError error={request.error === null ? null : describe(request.error)} />
          <Button
            label={t('customer.orders.returnSubmit')}
            loading={request.isPending}
            disabled={selected.size === 0 || reason.trim() === ''}
            onPress={() => {
              request.mutate(
                {
                  orderId,
                  reason: reason.trim(),
                  lines: data.lines
                    .filter((line) => selected.has(line.id))
                    .map((line) => ({ orderLineId: line.id, quantity: line.quantity })),
                },
                {
                  onSuccess: () => {
                    toast.show({ title: t('customer.orders.returnRequested'), tone: 'success' });
                    back();
                  },
                },
              );
            }}
            fullWidth
            size="lg"
          />
        </>
      ) : null}
    </Screen>
  );
}
