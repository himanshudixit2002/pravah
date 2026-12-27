import { Button, Radio, RadioGroup, SegmentedControl, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type PrizeClaimInput, type PrizeFulfilmentMethod, type Winning } from '../data/engagement';
import { EMPTY_ADDRESS, type AddressDraft, type AddressErrors } from '../shared/address';
import { AddressFields } from '../shared/components/AddressFields';
import { useFormatters } from '../shared/use-formatters';
import { toPrizeClaim } from './prize-claim';

export interface PrizeClaimFormProps {
  readonly winning: Winning;
  readonly submitting: boolean;
  readonly onSubmit: (claim: PrizeClaimInput) => void;
}

/** Delivery address or a pickup slot, whichever the prize allows (SPEC winner flow). */
export function PrizeClaimForm({ winning, submitting, onSubmit }: PrizeClaimFormProps) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const [method, setMethod] = useState<PrizeFulfilmentMethod>(winning.methods[0] ?? 'pickup');
  const [address, setAddress] = useState<AddressDraft>(EMPTY_ADDRESS);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [errors, setErrors] = useState<AddressErrors>({});
  const [slotMissing, setSlotMissing] = useState(false);

  const submit = () => {
    const claim = toPrizeClaim(
      winning.id,
      method === 'delivery' ? { method, address } : { method, pickupSlotId: slotId },
    );
    if (!claim.ok) {
      setErrors(claim.errors);
      setSlotMissing(claim.slotMissing);
      return;
    }
    setErrors({});
    setSlotMissing(false);
    onSubmit(claim.value);
  };

  return (
    <View className="gap-4" testID="prize-claim-form">
      {winning.methods.length > 1 ? (
        <SegmentedControl<PrizeFulfilmentMethod>
          accessibilityLabel={t('customer.winnings.methodLabel')}
          value={method}
          onChange={setMethod}
          options={winning.methods.map((value) => ({
            value,
            label: t(value === 'delivery' ? 'customer.winnings.delivery' : 'customer.winnings.pickup'),
          }))}
        />
      ) : null}
      {method === 'delivery' ? (
        <AddressFields value={address} onChange={setAddress} errors={errors} />
      ) : winning.pickupSlots.length === 0 ? (
        <Text tone="muted">{t('customer.winnings.noSlots')}</Text>
      ) : (
        <View className="gap-2">
          <RadioGroup
            value={slotId}
            onChange={(value) => {
              setSlotId(value);
              setSlotMissing(false);
            }}
            accessibilityLabel={t('customer.winnings.slotLabel')}
          >
            {winning.pickupSlots.map((slot) => (
              <Radio
                key={slot.id}
                value={slot.id}
                label={fmt.dateTime(slot.startsAt)}
                description={slot.branchName}
              />
            ))}
          </RadioGroup>
          {slotMissing ? (
            <Text variant="caption" tone="danger">
              {t('customer.winnings.slotRequired')}
            </Text>
          ) : null}
        </View>
      )}
      <Button
        label={t('customer.winnings.claim')}
        loading={submitting}
        loadingLabel={t('customer.winnings.claiming')}
        onPress={submit}
        fullWidth
        size="lg"
        disabled={method === 'pickup' && winning.pickupSlots.length === 0}
      />
    </View>
  );
}
