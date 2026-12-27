import { BottomSheet, Button } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type CartDiscount } from './cart';
import { DiscountEditor } from './DiscountEditor';
import { discountToInput, parseDiscountInput, type DiscountMode } from './discount-input';

export interface BillDiscountSheetProps {
  readonly open: boolean;
  readonly discount: CartDiscount | null;
  readonly currency: string;
  readonly onClose: () => void;
  readonly onSave: (discount: CartDiscount | null) => void;
}

/** A discount on the whole bill, shared across the lines before tax. */
export function BillDiscountSheet({
  open,
  discount,
  currency,
  onClose,
  onSave,
}: BillDiscountSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('business.discount.billTitle')}
      snapPoints={[0.5]}
      closeLabel={t('common.close')}
      testID="bill-discount-sheet"
    >
      {open ? (
        <BillDiscountForm
          discount={discount}
          currency={currency}
          onSave={(next) => {
            onSave(next);
            onClose();
          }}
        />
      ) : null}
    </BottomSheet>
  );
}

function BillDiscountForm({
  discount,
  currency,
  onSave,
}: {
  readonly discount: CartDiscount | null;
  readonly currency: string;
  readonly onSave: (discount: CartDiscount | null) => void;
}) {
  const { t } = useTranslation();
  const initial = discountToInput(discount);
  const [mode, setMode] = useState<DiscountMode>(initial.mode);
  const [text, setText] = useState(initial.text);
  const [invalid, setInvalid] = useState(false);
  return (
    <View className="gap-4">
      <DiscountEditor
        mode={mode}
        text={text}
        onModeChange={setMode}
        onTextChange={setText}
        errorText={invalid ? t('business.errors.discountInvalid') : undefined}
        testID="bill-discount"
      />
      <Button
        label={t('common.done')}
        fullWidth
        onPress={() => {
          const parsed = parseDiscountInput(mode, text, currency);
          if (parsed === 'invalid') {
            setInvalid(true);
            return;
          }
          onSave(parsed);
        }}
        testID="bill-discount-save"
      />
    </View>
  );
}
