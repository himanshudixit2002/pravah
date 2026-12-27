import { type DomainError, type Result } from '@pravah/kernel';
import { Divider, Money, Text } from '@pravah/ui-native';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useBusinessErrorMessage } from '../data/errors';
import { type CartTotals } from './pricing';

export interface CartTotalsViewProps {
  readonly totals: Result<CartTotals, DomainError>;
  readonly locale: string;
}

function Row({
  label,
  children,
  testID,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  return (
    <View className="flex-row items-center justify-between gap-3" testID={testID}>
      <Text variant="bodySm" tone="muted">
        {label}
      </Text>
      {children}
    </View>
  );
}

/**
 * The bill's breakdown as the receipt will print it: subtotal, discounts, GST, round-off, the
 * total, vouchers taken as payment and what is left to collect. A bill that cannot be priced
 * (a discount above its base) says why instead.
 */
export function CartTotalsView({ totals, locale }: CartTotalsViewProps) {
  const { t } = useTranslation();
  const describeError = useBusinessErrorMessage();
  if (!totals.ok) {
    const { message, code } = describeError(totals.error);
    return (
      <View accessible accessibilityRole="alert" className="gap-1" testID="cart-totals-error">
        <Text variant="bodySm" tone="danger">
          {message}
        </Text>
        <Text variant="caption" tone="muted">
          {t('errors.code', { code })}
        </Text>
      </View>
    );
  }
  const value = totals.value;
  return (
    <View className="gap-2" testID="cart-totals">
      <Row label={t('business.cart.subtotal')}>
        <Money value={value.subtotal} locale={locale} variant="bodySm" weight="regular" />
      </Row>
      {value.discountTotal.isZero() ? null : (
        <Row label={t('business.cart.discounts')} testID="cart-totals-discounts">
          <Money
            value={value.discountTotal.negate()}
            locale={locale}
            variant="bodySm"
            weight="regular"
            tone="success"
          />
        </Row>
      )}
      <Row label={t('business.cart.tax')}>
        <Money value={value.taxTotal} locale={locale} variant="bodySm" weight="regular" />
      </Row>
      {value.roundOff.isZero() ? null : (
        <Row label={t('business.cart.roundOff')}>
          <Money value={value.roundOff} locale={locale} variant="bodySm" weight="regular" signed />
        </Row>
      )}
      <Divider />
      <Row label={t('business.cart.total')} testID="cart-totals-grand">
        <Money value={value.grandTotal} locale={locale} variant="h4" />
      </Row>
      {value.voucherTenders.isZero() ? null : (
        <>
          <Row label={t('business.cart.vouchersAsPayment')}>
            <Money
              value={value.voucherTenders.negate()}
              locale={locale}
              variant="bodySm"
              weight="regular"
            />
          </Row>
          <Row label={t('business.cart.toCollect')} testID="cart-totals-payable">
            <Money value={value.payable} locale={locale} variant="h4" />
          </Row>
        </>
      )}
      <Text variant="caption" tone="muted">
        {t('business.cart.taxEstimateNote')}
      </Text>
    </View>
  );
}
