import { Input, SegmentedControl } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type DiscountMode } from './discount-input';

export interface DiscountEditorProps {
  readonly mode: DiscountMode;
  readonly text: string;
  readonly onModeChange: (mode: DiscountMode) => void;
  readonly onTextChange: (text: string) => void;
  readonly errorText?: string | undefined;
  readonly testID?: string | undefined;
}

/** None, a percentage or a flat rupee amount, for a line or the whole bill. */
export function DiscountEditor({
  mode,
  text,
  onModeChange,
  onTextChange,
  errorText,
  testID,
}: DiscountEditorProps) {
  const { t } = useTranslation();
  return (
    <View className="gap-3" testID={testID}>
      <SegmentedControl<DiscountMode>
        accessibilityLabel={t('business.discount.label')}
        value={mode}
        onChange={onModeChange}
        options={[
          { value: 'none', label: t('business.discount.none') },
          { value: 'percent', label: t('business.discount.percent') },
          { value: 'flat', label: t('business.discount.flat') },
        ]}
      />
      {mode === 'none' ? null : (
        <Input
          label={
            mode === 'percent'
              ? t('business.discount.percentLabel')
              : t('business.discount.flatLabel')
          }
          value={text}
          onChangeText={onTextChange}
          keyboardType="decimal-pad"
          errorText={errorText}
          testID={testID === undefined ? undefined : `${testID}-value`}
        />
      )}
    </View>
  );
}
