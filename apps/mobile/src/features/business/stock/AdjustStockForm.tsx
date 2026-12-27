import { type UnitCode } from '@pravah/kernel';
import { Button, Chip, Input, SegmentedControl, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  ADJUST_REASONS,
  MAX_REASON_LENGTH,
  checkAdjustForm,
  previewOnHand,
  type AdjustMode,
  type AdjustProblem,
  type AdjustReason,
  type AdjustSubmission,
} from './adjust-form';

export interface AdjustStockFormProps {
  readonly unit: UnitCode;
  /** On hand at this branch now (decimal string), for the preview. */
  readonly onHand: string;
  readonly submitting: boolean;
  /** The server's refusal, already translated. */
  readonly errorMessage: string | null;
  readonly onSubmit: (submission: AdjustSubmission) => void;
}

/**
 * A shelf adjustment with a reason: add, remove or set the counted quantity, a preset reason or
 * the cashier's own words, and a preview of the new on-hand quantity before saving.
 */
export function AdjustStockForm({
  unit,
  onHand,
  submitting,
  errorMessage,
  onSubmit,
}: AdjustStockFormProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<AdjustMode>('remove');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<AdjustReason | null>(null);
  const [otherReason, setOtherReason] = useState('');
  const [problems, setProblems] = useState<readonly AdjustProblem[]>([]);
  const preview = previewOnHand(onHand, mode, quantity, unit);

  const submit = () => {
    const checked = checkAdjustForm({ mode, quantity, reason, otherReason }, unit, (preset) =>
      t(`business.stock.reasons.${preset}`),
    );
    if (!checked.ok) {
      setProblems(checked.problems);
      return;
    }
    setProblems([]);
    onSubmit(checked.submission);
  };

  return (
    <View className="gap-4" testID="adjust-stock-form">
      <SegmentedControl<AdjustMode>
        accessibilityLabel={t('business.stock.modeLabel')}
        value={mode}
        onChange={setMode}
        options={[
          { value: 'add', label: t('business.stock.modes.add') },
          { value: 'remove', label: t('business.stock.modes.remove') },
          { value: 'count', label: t('business.stock.modes.count') },
        ]}
      />
      <Input
        label={
          mode === 'count'
            ? t('business.stock.countedLabel', { unit })
            : t('business.stock.quantityLabel', { unit })
        }
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="decimal-pad"
        errorText={
          problems.includes('quantityInvalid') ? t('business.errors.quantityInvalid') : undefined
        }
        testID="adjust-quantity"
      />
      {preview === null ? null : (
        <Text variant="bodySm" tone="muted" testID="adjust-preview">
          {t('business.stock.preview', { from: onHand, to: preview, unit })}
        </Text>
      )}
      <View className="gap-2">
        <Text variant="label">{t('business.stock.reasonLabel')}</Text>
        <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
          {ADJUST_REASONS.map((preset) => (
            <Chip
              key={preset}
              label={t(`business.stock.reasons.${preset}`)}
              selected={reason === preset}
              accessibilityRole="radio"
              accessibilityState={{ selected: reason === preset }}
              onPress={() => {
                setReason(preset);
              }}
            />
          ))}
        </View>
        {reason === 'other' ? (
          <Input
            label={t('business.stock.otherReason')}
            value={otherReason}
            onChangeText={setOtherReason}
            maxLength={MAX_REASON_LENGTH}
            testID="adjust-other-reason"
          />
        ) : null}
        {problems.includes('reasonRequired') || problems.includes('reasonTooLong') ? (
          <Text variant="caption" tone="danger" accessibilityRole="alert">
            {t('business.errors.reasonRequired')}
          </Text>
        ) : null}
      </View>
      {errorMessage === null ? null : (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert">
          {errorMessage}
        </Text>
      )}
      <Button
        label={t('business.stock.save')}
        fullWidth
        loading={submitting}
        onPress={submit}
        testID="adjust-save"
      />
    </View>
  );
}
