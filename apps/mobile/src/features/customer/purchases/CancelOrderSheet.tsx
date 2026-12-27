import { BottomSheet, Button, Radio, RadioGroup, TextArea } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export const CANCEL_REASONS = ['changedMind', 'mistake', 'betterPrice', 'tooSlow', 'other'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

const REASON_KEYS = {
  changedMind: 'customer.orders.cancelReasons.changedMind',
  mistake: 'customer.orders.cancelReasons.mistake',
  betterPrice: 'customer.orders.cancelReasons.betterPrice',
  tooSlow: 'customer.orders.cancelReasons.tooSlow',
  other: 'customer.orders.cancelReasons.other',
} as const satisfies Record<CancelReason, string>;

/** Why the customer cancels (orders-fulfillment records a reason on every cancellation). */
export function CancelOrderSheet({
  open,
  submitting,
  onClose,
  onConfirm,
}: {
  readonly open: boolean;
  readonly submitting: boolean;
  readonly onClose: () => void;
  readonly onConfirm: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<CancelReason | null>(null);
  const [other, setOther] = useState('');
  const reason = choice === null ? '' : choice === 'other' ? other.trim() : t(REASON_KEYS[choice]);
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('customer.orders.cancelTitle')}
      closeLabel={t('common.close')}
      snapPoints={[0.6, 0.9]}
      scrollable
      testID="cancel-order-sheet"
    >
      <View className="gap-4">
        <RadioGroup
          value={choice}
          onChange={(value) => {
            setChoice(CANCEL_REASONS.find((item) => item === value) ?? null);
          }}
          accessibilityLabel={t('customer.orders.cancelTitle')}
        >
          {CANCEL_REASONS.map((value) => (
            <Radio key={value} value={value} label={t(REASON_KEYS[value])} />
          ))}
        </RadioGroup>
        {choice === 'other' ? (
          <TextArea
            label={t('customer.orders.cancelOther')}
            value={other}
            onChangeText={setOther}
            maxLength={500}
            minRows={3}
          />
        ) : null}
        <Button
          variant="destructive"
          label={t('customer.orders.cancelConfirm')}
          loading={submitting}
          disabled={reason === ''}
          onPress={() => {
            onConfirm(reason);
          }}
          fullWidth
        />
      </View>
    </BottomSheet>
  );
}
