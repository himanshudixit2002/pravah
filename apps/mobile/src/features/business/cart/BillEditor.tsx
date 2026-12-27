import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, Card, Chip, EmptyState, SectionHeader, Text, useTheme } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ProductPicker } from '../catalog/ProductPicker';
import { CustomerSheet } from '../customers/CustomerSheet';
import { useLocale } from '../data/format';
import { CodeSheet } from '../rewards/CodeSheet';
import { BillDiscountSheet } from './BillDiscountSheet';
import { CartLines } from './CartLines';
import { CartTotalsView } from './CartTotalsView';
import { type CartController } from './cart-state';
import { type CartLine } from './cart';
import { cartItemFromSnapshot } from './catalog-item';
import { describeDiscount } from './discount-input';
import { LineSheet } from './LineSheet';
import { ManualItemSheet } from './ManualItemSheet';
import { priceCart } from './pricing';

export interface BillEditorProps {
  readonly controller: CartController;
  /** Coupons and vouchers at the counter (POS); the quick invoice leaves them out. */
  readonly allowCodes: boolean;
  readonly testID: string;
}

/**
 * Building a bill, shared by the POS and the quick invoice: the customer, products by search, scan
 * or manual entry, lines with quantity and discount, a bill discount, codes, and the totals.
 */
export function BillEditor({ controller, allowCodes, testID }: BillEditorProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const locale = useLocale();
  const { cart, totals, dispatch, add } = controller;
  const [manualOpen, setManualOpen] = useState(false);
  const [editing, setEditing] = useState<CartLine | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [codesOpen, setCodesOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const withoutCodes = cart.lines.length === 0 ? null : priceCart({ ...cart, codes: [] });
  const billBeforeCodes = withoutCodes?.ok === true ? withoutCodes.value.grandTotal : null;

  return (
    <View className="gap-4" testID={testID}>
      <Card variant="filled" padding="sm">
        <View className="flex-row items-center gap-3">
          <Ionicons name="person-circle-outline" size={28} color={theme.colors.mutedForeground} />
          <View className="flex-1">
            <Text variant="label" numberOfLines={1}>
              {cart.customer?.name ?? t('business.bill.walkIn')}
            </Text>
            {cart.customer?.phone ? (
              <Text variant="caption" tone="muted">
                {cart.customer.phone}
              </Text>
            ) : null}
          </View>
          {cart.customer === null ? (
            <Button
              size="sm"
              variant="outline"
              label={t('business.bill.addCustomer')}
              onPress={() => {
                setCustomerOpen(true);
              }}
              testID={`${testID}-add-customer`}
            />
          ) : (
            <Button
              size="sm"
              variant="ghost"
              label={t('business.bill.removeCustomer')}
              onPress={() => {
                dispatch({ type: 'customer', customer: null });
              }}
            />
          )}
        </View>
      </Card>

      <ProductPicker
        placeholder={t('business.picker.placeholder')}
        onPick={(snapshot) => {
          add(cartItemFromSnapshot(snapshot));
        }}
        onManual={() => {
          setManualOpen(true);
        }}
        testID={`${testID}-picker`}
      />

      {cart.lines.length === 0 ? (
        <EmptyState
          fill={false}
          title={t('business.bill.emptyTitle')}
          description={t('business.bill.emptyDescription')}
        />
      ) : (
        <View className="gap-3">
          <SectionHeader title={t('business.bill.items')} count={cart.lines.length} />
          <CartLines
            cart={cart}
            totals={totals}
            locale={locale}
            dispatch={dispatch}
            onEditLine={setEditing}
          />
          <View className="flex-row flex-wrap gap-2">
            <Chip
              label={
                cart.billDiscount === null
                  ? t('business.bill.addDiscount')
                  : t('business.bill.billDiscount', {
                      discount: describeDiscount(cart.billDiscount, locale),
                    })
              }
              selected={cart.billDiscount !== null}
              onPress={() => {
                setDiscountOpen(true);
              }}
            />
            {allowCodes ? (
              <Chip
                label={t('business.bill.applyCode')}
                onPress={() => {
                  setCodesOpen(true);
                }}
                testID={`${testID}-apply-code`}
              />
            ) : null}
            {cart.codes.map((code) => (
              <Chip
                key={code.code}
                selected
                label={`${code.code} · ${code.amount.format({ locale })}`}
                onRemove={() => {
                  dispatch({ type: 'removeCode', code: code.code });
                }}
                removeLabel={t('business.bill.removeCode')}
              />
            ))}
          </View>
          {totals === null ? null : <CartTotalsView totals={totals} locale={locale} />}
        </View>
      )}

      <ManualItemSheet
        open={manualOpen}
        onClose={() => {
          setManualOpen(false);
        }}
        onAdd={(item, quantity) => {
          add(item, quantity);
        }}
      />
      <LineSheet
        line={editing}
        currency={cart.currency}
        locale={locale}
        onClose={() => {
          setEditing(null);
        }}
        dispatch={dispatch}
      />
      <BillDiscountSheet
        open={discountOpen}
        discount={cart.billDiscount}
        currency={cart.currency}
        onClose={() => {
          setDiscountOpen(false);
        }}
        onSave={(discount) => {
          dispatch({ type: 'billDiscount', discount });
        }}
      />
      {allowCodes ? (
        <CodeSheet
          open={codesOpen}
          onClose={() => {
            setCodesOpen(false);
          }}
          onApply={(code) => {
            dispatch({ type: 'applyCode', code });
          }}
          billTotal={billBeforeCodes}
          customerId={cart.customer?.id ?? null}
          appliedCodes={cart.codes.map((code) => code.code)}
        />
      ) : null}
      <CustomerSheet
        open={customerOpen}
        onClose={() => {
          setCustomerOpen(false);
        }}
        onSelect={(customer) => {
          dispatch({ type: 'customer', customer });
        }}
      />
    </View>
  );
}
