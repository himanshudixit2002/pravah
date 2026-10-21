import type { CountryCode, Phone } from '@pravah/kernel';
import { View } from 'react-native';
import { formatNationalDigits, phoneFromDigits, sanitizePhoneDigits } from '../lib/phone-input';
import { tw } from '../theme/classes';
import { Input, type InputProps } from './Input';
import { Text } from './Text';

export interface PhoneInputProps extends Omit<
  InputProps,
  'value' | 'onChangeText' | 'keyboardType' | 'leftAdornment'
> {
  /** National digits only, e.g. "9876543210". */
  readonly value: string;
  readonly onChangeText: (digits: string) => void;
  /** Receives the validated kernel `Phone`, or null while incomplete/invalid. */
  readonly onChangePhone?: ((phone: Phone | null) => void) | undefined;
  readonly country?: CountryCode;
  /** Dial code shown as a prefix, e.g. "+91". */
  readonly dialCode?: string;
  /** Max national digits. Default 10 (India). */
  readonly maxDigits?: number;
}

/** Indian mobile number entry with a fixed dial-code prefix and kernel validation. */
export function PhoneInput({
  value,
  onChangeText,
  onChangePhone,
  country = 'IN',
  dialCode = '+91',
  maxDigits = 10,
  placeholder = '98765 43210',
  ...rest
}: PhoneInputProps) {
  const handleChange = (text: string) => {
    const digits = sanitizePhoneDigits(text, maxDigits);
    onChangeText(digits);
    onChangePhone?.(phoneFromDigits(digits, country));
  };
  return (
    <Input
      value={formatNationalDigits(value)}
      onChangeText={handleChange}
      keyboardType="phone-pad"
      inputMode="tel"
      textContentType="telephoneNumber"
      autoComplete="tel-national"
      placeholder={placeholder}
      maxLength={maxDigits + 1}
      leftAdornment={
        <View className={`rounded-md px-2 py-1 ${tw.muted}`}>
          <Text variant="label" tone="muted">
            {dialCode}
          </Text>
        </View>
      }
      {...rest}
    />
  );
}
