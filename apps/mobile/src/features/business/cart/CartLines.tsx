import { Quantity, type DomainError, type Result } from '@pravah/kernel';
import { Money, PressableScale, Stepper, Text } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { quantityString } from '../data/format';
import { type CartAction } from './cart-state';
import { type Cart, type CartLine } from './cart';
import { describeDiscount } from './discount-input';
import { grossOf, type CartTotals } from './pricing';

export interface CartLinesProps {
  readonly cart: Cart;
  readonly totals: Result<CartTotals, DomainError> | null;
  readonly locale: string;
  readonly dispatch: (action: CartAction) => void;
  readonly onEditLine: (line: CartLine) => void;
}

/** Whole units step by one; the stepper shows loose goods (1.25 kg) as typed. */
function wholeUnits(line: CartLine): number {
  return Number(line.quantity.scaled / 1000n);
}

/**
 * The lines of the bill: name, price times quantity, the line amount after its discount, a
 * stepper for whole quantities and a tap to edit quantity or discount.
 */
export function CartLines({ cart, totals, locale, dispatch, onEditLine }: CartLinesProps) {
  const { t } = useTranslation();
  const priced = totals?.ok === true ? totals.value.lines : [];
  return (
    <View accessibilityRole="list" className="gap-3" testID="cart-lines">
      {cart.lines.map((line) => {
        const pricedLine = priced.find((entry) => entry.lineId === line.id);
        const amount =
          pricedLine === undefined
            ? grossOf(line.unitPrice, line.quantity)
            : pricedLine.gross.subtract(pricedLine.lineDiscount);
        const whole = line.quantity.isWhole();
        return (
          <View
            key={line.id}
            className="flex-row items-center gap-3"
            testID={`cart-line-${line.id}`}
          >
            <PressableScale
              className="gap-0.5"
              containerStyle={{ flex: 1 }}
              accessibilityRole="button"
              accessibilityLabel={t('business.cart.lineLabel', {
                name: line.name,
                quantity: quantityString(line.quantity),
                unit: line.unit,
              })}
              accessibilityHint={t('business.cart.editHint')}
              onPress={() => {
                onEditLine(line);
              }}
            >
              <Text variant="body" weight="medium" numberOfLines={2}>
                {line.name}
              </Text>
              <Text variant="caption" tone="muted">
                {t('business.cart.priceTimesQuantity', {
                  price: line.unitPrice.format({ locale }),
                  quantity: quantityString(line.quantity),
                  unit: line.unit,
                })}
              </Text>
              {line.discount === null ? null : (
                <Text variant="caption" tone="success">
                  {t('business.cart.lineDiscount', {
                    discount: describeDiscount(line.discount, locale),
                  })}
                </Text>
              )}
            </PressableScale>
            {whole ? (
              <Stepper
                size="sm"
                value={wholeUnits(line)}
                min={0}
                max={9999}
                onChange={(value) => {
                  dispatch({
                    type: 'quantity',
                    lineId: line.id,
                    quantity: Quantity.of(value, line.unit),
                  });
                }}
                decrementLabel={t('business.cart.decrease', { name: line.name })}
                incrementLabel={t('business.cart.increase', { name: line.name })}
                accessibilityLabel={t('business.cart.quantityOf', { name: line.name })}
              />
            ) : null}
            <Money
              value={amount}
              locale={locale}
              variant="bodySm"
              className="min-w-20 text-right"
            />
          </View>
        );
      })}
    </View>
  );
}
