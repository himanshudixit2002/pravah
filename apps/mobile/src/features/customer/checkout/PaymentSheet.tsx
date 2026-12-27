import { BottomSheet, Button, Card, Money, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type PaymentCheckout, type PaymentOutcome } from '../data/checkout';
import { useFormatters } from '../shared/use-formatters';

export interface PaymentSheetProps {
  readonly checkout: PaymentCheckout | null;
  readonly submitting: boolean;
  readonly onMockOutcome: (outcome: PaymentOutcome) => void;
  /** Real gateway: the app ships no native Razorpay SDK, so the web checkout takes over. */
  readonly onPayOnWeb: () => void;
  readonly onClose: () => void;
}

/**
 * Pays a pay-online order. Without a Razorpay key the payments module runs its mock gateway and
 * this sheet is its test checkout (no money moves); with a key, payment continues in the web
 * checkout, which loads Razorpay's own SDK.
 */
export function PaymentSheet({
  checkout,
  submitting,
  onMockOutcome,
  onPayOnWeb,
  onClose,
}: PaymentSheetProps) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  return (
    <BottomSheet
      open={checkout !== null}
      onClose={onClose}
      title={t('customer.payment.title')}
      closeLabel={t('common.close')}
      snapPoints={[0.55]}
      dismissOnBackdropPress={!submitting}
      testID="payment-sheet"
    >
      {checkout === null ? null : (
        <View className="gap-4">
          <View className="items-center gap-1">
            <Text tone="muted">{checkout.description}</Text>
            <Money value={checkout.amount} locale={fmt.locale} variant="display" />
          </View>
          {checkout.provider === 'mock' ? (
            <>
              <Card variant="filled" padding="md">
                <Text variant="bodySm" tone="muted">
                  {t('customer.payment.testNotice')}
                </Text>
              </Card>
              <Button
                label={t('customer.payment.payTest', { amount: fmt.money(checkout.amount) })}
                loading={submitting}
                onPress={() => {
                  onMockOutcome('captured');
                }}
                fullWidth
                size="lg"
                testID="payment-pay"
              />
              <Button
                variant="ghost"
                label={t('customer.payment.declineTest')}
                disabled={submitting}
                onPress={() => {
                  onMockOutcome('failed');
                }}
                fullWidth
              />
            </>
          ) : (
            <>
              <Text variant="bodySm" tone="muted">
                {t('customer.payment.webNotice')}
              </Text>
              <Button label={t('customer.payment.payOnWeb')} onPress={onPayOnWeb} fullWidth size="lg" />
            </>
          )}
        </View>
      )}
    </BottomSheet>
  );
}
