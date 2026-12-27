import { Input } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type AddressDraft, type AddressErrors, type AddressField } from '../address';

const ERROR_KEYS = {
  'name.required': 'customer.address.errors.nameRequired',
  'phone.required': 'customer.address.errors.phoneRequired',
  'phone.invalid': 'customer.address.errors.phoneInvalid',
  'line1.required': 'customer.address.errors.line1Required',
  'city.required': 'customer.address.errors.cityRequired',
  'pincode.required': 'customer.address.errors.pincodeRequired',
  'pincode.invalid': 'customer.address.errors.pincodeInvalid',
} as const;

type ErrorId = keyof typeof ERROR_KEYS;

/** Name, mobile and an Indian postal address (prize delivery, storefront delivery). */
export function AddressFields({
  value,
  onChange,
  errors,
}: {
  readonly value: AddressDraft;
  readonly onChange: (value: AddressDraft) => void;
  readonly errors: AddressErrors;
}) {
  const { t } = useTranslation();
  const errorText = (field: AddressField): string | undefined => {
    const problem = errors[field];
    if (problem === undefined) return undefined;
    const id = `${field}.${problem}`;
    return Object.hasOwn(ERROR_KEYS, id) ? t(ERROR_KEYS[id as ErrorId]) : undefined;
  };
  const set = (field: AddressField) => (text: string) => {
    onChange({ ...value, [field]: text });
  };
  return (
    <View className="gap-3">
      <Input
        label={t('customer.address.name')}
        value={value.name}
        onChangeText={set('name')}
        autoComplete="name"
        textContentType="name"
        errorText={errorText('name')}
      />
      <Input
        label={t('customer.address.phone')}
        value={value.phone}
        onChangeText={set('phone')}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={14}
        errorText={errorText('phone')}
      />
      <Input
        label={t('customer.address.line1')}
        value={value.line1}
        onChangeText={set('line1')}
        autoComplete="address-line1"
        errorText={errorText('line1')}
      />
      <Input
        label={t('customer.address.line2')}
        value={value.line2}
        onChangeText={set('line2')}
        autoComplete="address-line2"
      />
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Input
            label={t('customer.address.city')}
            value={value.city}
            onChangeText={set('city')}
            errorText={errorText('city')}
          />
        </View>
        <View className="flex-1">
          <Input
            label={t('customer.address.pincode')}
            value={value.pincode}
            onChangeText={set('pincode')}
            keyboardType="number-pad"
            autoComplete="postal-code"
            maxLength={6}
            errorText={errorText('pincode')}
          />
        </View>
      </View>
    </View>
  );
}
