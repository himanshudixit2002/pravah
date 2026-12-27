import { BottomSheet, Button, Input, Money, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { parseQuantity, quantityString } from '../data/format';
import { type CartAction } from './cart-state';
import { type CartLine } from './cart';
import { DiscountEditor } from './DiscountEditor';
import { discountToInput, parseDiscountInput, type DiscountMode } from './discount-input';

export interface LineSheetProps {
  /** The line being edited; null keeps the sheet closed. */
  readonly line: CartLine | null;
  readonly currency: string;
  readonly locale: string;
  readonly onClose: () => void;
  readonly dispatch: (action: CartAction) => void;
}

/** Quantity (fractions for loose goods) and the line's own discount, or remove the line. */
export function LineSheet({ line, currency, locale, onClose, dispatch }: LineSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={line !== null}
      onClose={onClose}
      title={line?.name}
      snapPoints={[0.7]}
      scrollable
      closeLabel={t('common.close')}
      testID="cart-line-sheet"
    >
      {line === null ? null : (
        <LineForm
          key={line.id}
          line={line}
          currency={currency}
          locale={locale}
          onDone={onClose}
          dispatch={dispatch}
        />
      )}
    </BottomSheet>
  );
}

function LineForm({
  line,
  currency,
  locale,
  onDone,
  dispatch,
}: {
  readonly line: CartLine;
  readonly currency: string;
  readonly locale: string;
  readonly onDone: () => void;
  readonly dispatch: (action: CartAction) => void;
}) {
  const { t } = useTranslation();
  const initial = discountToInput(line.discount);
  const [quantity, setQuantity] = useState(quantityString(line.quantity));
  const [mode, setMode] = useState<DiscountMode>(initial.mode);
  const [text, setText] = useState(initial.text);
  const [quantityError, setQuantityError] = useState(false);
  const [discountError, setDiscountError] = useState(false);

  const save = () => {
    const parsedQuantity = parseQuantity(quantity, line.unit);
    const discount = parseDiscountInput(mode, text, currency);
    setQuantityError(parsedQuantity === null);
    setDiscountError(discount === 'invalid');
    if (parsedQuantity === null || discount === 'invalid') return;
    dispatch({ type: 'quantity', lineId: line.id, quantity: parsedQuantity });
    dispatch({ type: 'lineDiscount', lineId: line.id, discount });
    onDone();
  };

  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <Text variant="bodySm" tone="muted">
          {t('business.cart.unitPrice')}
        </Text>
        <Money value={line.unitPrice} locale={locale} variant="bodySm" />
      </View>
      <Input
        label={t('business.cart.quantityIn', { unit: line.unit })}
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="decimal-pad"
        errorText={quantityError ? t('business.errors.quantityInvalid') : undefined}
        testID="cart-line-quantity"
      />
      <DiscountEditor
        mode={mode}
        text={text}
        onModeChange={setMode}
        onTextChange={setText}
        errorText={discountError ? t('business.errors.discountInvalid') : undefined}
        testID="cart-line-discount"
      />
      <View className="flex-row gap-2">
        <Button
          variant="destructive"
          label={t('business.cart.removeLine')}
          onPress={() => {
            dispatch({ type: 'remove', lineId: line.id });
            onDone();
          }}
        />
        <View className="flex-1">
          <Button label={t('common.done')} fullWidth onPress={save} testID="cart-line-save" />
        </View>
      </View>
    </View>
  );
}
