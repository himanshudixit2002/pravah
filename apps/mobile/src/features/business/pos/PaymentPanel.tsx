import Ionicons from '@expo/vector-icons/Ionicons';
import { Money as KernelMoney } from '@pravah/kernel';
import {
  Button,
  Card,
  IconButton,
  Input,
  Money,
  MoneyInput,
  Text,
  useTheme,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  changeFor,
  newTender,
  planTenders,
  remainingDue,
  TENDER_METHODS,
  type Tender,
  type TenderMethod,
  type TenderPlan,
} from '../cart/tenders';
import { useBusinessErrorMessage } from '../data/errors';

export interface PaymentPanelProps {
  readonly grandTotal: KernelMoney;
  /** Vouchers accepted as payment for this bill. */
  readonly voucherTotal: KernelMoney;
  readonly hasCustomer: boolean;
  readonly locale: string;
  readonly newId: () => string;
  readonly completing: boolean;
  /** Why the sale cannot be completed right now (no connection, not connected), if so. */
  readonly blockedReason: string | null;
  readonly onComplete: (plan: TenderPlan) => void;
}

const METHOD_ICONS = {
  cash: 'cash-outline',
  upi: 'phone-portrait-outline',
  card: 'card-outline',
} as const;

/**
 * Split payments at the counter: one tap adds a payment pre-filled with what is still due; cash
 * takes the note received and shows the change; the plan is checked like the sales module checks
 * it (nothing above the bill, an unpaid remainder only for a named customer) before completing.
 */
export function PaymentPanel({
  grandTotal,
  voucherTotal,
  hasCustomer,
  locale,
  newId,
  completing,
  blockedReason,
  onComplete,
}: PaymentPanelProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const describeError = useBusinessErrorMessage();
  const [tenders, setTenders] = useState<readonly Tender[]>([]);
  const due = remainingDue(grandTotal, tenders, voucherTotal);
  const plan = planTenders({ grandTotal, tenders, voucherTotal, hasCustomer });
  const change = plan.ok ? plan.value.change : null;

  const update = (id: string, patch: Partial<Tender>) => {
    setTenders((current) =>
      current.map((tender) => (tender.id === id ? { ...tender, ...patch } : tender)),
    );
  };
  const add = (method: TenderMethod) => {
    setTenders((current) => [...current, newTender(newId(), method, due)]);
  };

  return (
    <View className="gap-4" testID="payment-panel">
      <View className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text variant="bodySm" tone="muted">
            {t('business.payment.total')}
          </Text>
          <Money value={grandTotal} locale={locale} variant="h3" testID="payment-total" />
        </View>
        {voucherTotal.isZero() ? null : (
          <View className="flex-row items-center justify-between">
            <Text variant="bodySm" tone="muted">
              {t('business.cart.vouchersAsPayment')}
            </Text>
            <Money value={voucherTotal.negate()} locale={locale} variant="bodySm" />
          </View>
        )}
        <View className="flex-row items-center justify-between">
          <Text variant="bodySm" tone="muted">
            {t('business.payment.due')}
          </Text>
          <Money value={due} locale={locale} variant="body" testID="payment-due" />
        </View>
      </View>

      {tenders.map((tender) => (
        <Card key={tender.id} variant="outline" padding="sm" testID={`tender-${tender.method}`}>
          <View className="gap-2">
            <View className="flex-row items-center gap-2">
              <Ionicons name={METHOD_ICONS[tender.method]} size={20} color={theme.colors.primary} />
              <Text variant="label" className="flex-1">
                {t(`business.payment.methods.${tender.method}`)}
              </Text>
              <IconButton
                icon={<Ionicons name="trash-outline" size={18} color={theme.colors.destructive} />}
                accessibilityLabel={t('business.payment.remove', {
                  method: t(`business.payment.methods.${tender.method}`),
                })}
                variant="ghost"
                size="sm"
                onPress={() => {
                  setTenders((current) => current.filter((entry) => entry.id !== tender.id));
                }}
              />
            </View>
            <MoneyInput
              label={t('business.payment.amount')}
              value={tender.amount}
              onChange={(amount) => {
                update(tender.id, { amount: amount ?? KernelMoney.zero(grandTotal.currency) });
              }}
              testID={`tender-${tender.method}-amount`}
            />
            {tender.method === 'cash' ? (
              <>
                <MoneyInput
                  label={t('business.payment.received')}
                  value={tender.tendered}
                  onChange={(tendered) => {
                    update(tender.id, { tendered });
                  }}
                  testID="tender-cash-received"
                />
                {changeFor(tender.amount, tender.tendered) === null ? null : (
                  <Text variant="bodySm" tone="success" testID="tender-cash-change">
                    {t('business.payment.changeFor', {
                      amount: changeFor(tender.amount, tender.tendered)?.format({ locale }) ?? '',
                    })}
                  </Text>
                )}
              </>
            ) : (
              <Input
                label={t('business.payment.reference')}
                value={tender.reference ?? ''}
                onChangeText={(reference) => {
                  update(tender.id, { reference: reference.trim() === '' ? null : reference });
                }}
                autoCapitalize="characters"
                testID={`tender-${tender.method}-reference`}
              />
            )}
          </View>
        </Card>
      ))}

      <View className="flex-row flex-wrap gap-2">
        {TENDER_METHODS.map((method) => (
          <Button
            key={method}
            variant="outline"
            size="sm"
            label={t(`business.payment.add.${method}`)}
            leftIcon={
              <Ionicons name={METHOD_ICONS[method]} size={16} color={theme.colors.foreground} />
            }
            onPress={() => {
              add(method);
            }}
            testID={`payment-add-${method}`}
          />
        ))}
      </View>

      {plan.ok ? (
        <View className="gap-1">
          {change?.isPositive() ? (
            <Text variant="h4" tone="success" testID="payment-change">
              {t('business.payment.change', { amount: change.format({ locale }) })}
            </Text>
          ) : null}
          {plan.value.outstanding.isPositive() ? (
            <Text variant="bodySm" tone="warning" testID="payment-outstanding">
              {t('business.payment.outstanding', {
                amount: plan.value.outstanding.format({ locale }),
              })}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert" testID="payment-error">
          {describeError(plan.error).message}
        </Text>
      )}

      {blockedReason === null ? null : (
        <Text variant="caption" tone="muted">
          {blockedReason}
        </Text>
      )}
      <Button
        label={t('business.payment.complete')}
        size="lg"
        fullWidth
        loading={completing}
        disabled={!plan.ok || blockedReason !== null}
        onPress={() => {
          if (plan.ok) onComplete(plan.value);
        }}
        testID="payment-complete"
      />
    </View>
  );
}
