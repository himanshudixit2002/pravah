import { type Money, type Quantity } from '@pravah/kernel';
import {
  BottomSheet,
  Button,
  Input,
  MoneyInput,
  SegmentedControl,
  Switch,
  Text,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { GST_SLABS } from './catalog-item';
import { type CartItem } from './cart';
import { checkManualItem, MANUAL_NAME_MAX_LENGTH, type ManualItemProblem } from './manual-item';

export interface ManualItemSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onAdd: (item: CartItem, quantity: Quantity) => void;
}

type Slab = `${(typeof GST_SLABS)[number]}`;

/** A typed line for something that is not in the catalog: name, price, quantity and GST slab. */
export function ManualItemSheet({ open, onClose, onAdd }: ManualItemSheetProps) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [price, setPrice] = useState<Money | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [slab, setSlab] = useState<Slab>('1800');
  const [inclusive, setInclusive] = useState(false);
  const [problems, setProblems] = useState<readonly ManualItemProblem[]>([]);

  const reset = () => {
    setName('');
    setPrice(null);
    setQuantity('1');
    setProblems([]);
  };

  const submit = () => {
    const checked = checkManualItem({
      name,
      price,
      quantity,
      taxRateBasisPoints: Number(slab),
      priceIncludesTax: inclusive,
    });
    if (!checked.ok) {
      setProblems(checked.problems);
      return;
    }
    onAdd(checked.item, checked.quantity);
    reset();
    onClose();
  };

  const problem = (key: ManualItemProblem) =>
    problems.includes(key) ? t(`business.manualItem.${key}`) : undefined;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('business.manualItem.title')}
      snapPoints={[0.85]}
      scrollable
      closeLabel={t('common.close')}
      testID="manual-item-sheet"
      footer={
        <Button
          label={t('business.manualItem.add')}
          fullWidth
          onPress={submit}
          testID="manual-item-add"
        />
      }
    >
      <View className="gap-4">
        <Input
          label={t('business.manualItem.name')}
          value={name}
          onChangeText={setName}
          maxLength={MANUAL_NAME_MAX_LENGTH}
          errorText={problem('nameRequired') ?? problem('nameTooLong')}
          autoCapitalize="sentences"
          testID="manual-item-name"
        />
        <MoneyInput
          label={t('business.manualItem.price')}
          value={price}
          onChange={setPrice}
          errorText={problem('priceRequired')}
          testID="manual-item-price"
        />
        <Input
          label={t('business.manualItem.quantity')}
          value={quantity}
          onChangeText={setQuantity}
          keyboardType="decimal-pad"
          errorText={problem('quantityInvalid')}
          testID="manual-item-quantity"
        />
        <View className="gap-2">
          <Text variant="label">{t('business.manualItem.gst')}</Text>
          <SegmentedControl<Slab>
            accessibilityLabel={t('business.manualItem.gst')}
            value={slab}
            onChange={setSlab}
            options={GST_SLABS.map((bp) => ({
              value: `${bp}`,
              label: t('business.manualItem.slab', { rate: bp / 100 }),
            }))}
          />
        </View>
        <Switch
          value={inclusive}
          onValueChange={setInclusive}
          label={t('business.manualItem.inclusive')}
          description={t('business.manualItem.inclusiveHelp')}
        />
      </View>
    </BottomSheet>
  );
}
