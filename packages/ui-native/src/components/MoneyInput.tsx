import { Currency, type CurrencyCode, type Money } from '@pravah/kernel';
import { useState } from 'react';
import type { TextInputFocusEvent } from 'react-native';
import { moneyToText, parseMoneyText, sanitizeMoneyText } from '../lib/money-input';
import { Input, type InputProps } from './Input';
import { Text } from './Text';

export interface MoneyInputProps extends Omit<
  InputProps,
  'value' | 'onChange' | 'onChangeText' | 'keyboardType' | 'leftAdornment'
> {
  readonly value: Money | null;
  readonly onChange: (value: Money | null) => void;
  /** ISO code; defaults to INR. */
  readonly currency?: CurrencyCode;
  /** Hide the currency symbol prefix. */
  readonly hideSymbol?: boolean;
}

/**
 * Amounts in major units with exact minor-unit parsing (no floats). While focused the field shows
 * the raw draft; on blur it snaps to the canonical formatting of the parsed value.
 */
export function MoneyInput({
  value,
  onChange,
  currency = 'INR',
  hideSymbol = false,
  onFocus,
  onBlur,
  placeholder = '0',
  ...rest
}: MoneyInputProps) {
  const cur = Currency.get(currency);
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? moneyToText(value);

  const handleChange = (text: string) => {
    const clean = sanitizeMoneyText(text, cur.minorUnits);
    setDraft(clean);
    onChange(parseMoneyText(clean, cur.code));
  };

  const handleFocus = (event: TextInputFocusEvent) => {
    setDraft(moneyToText(value));
    onFocus?.(event);
  };

  const handleBlur = (event: TextInputFocusEvent) => {
    setDraft(null);
    onBlur?.(event);
  };

  return (
    <Input
      value={shown}
      onChangeText={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      keyboardType={cur.minorUnits > 0 ? 'decimal-pad' : 'number-pad'}
      inputMode={cur.minorUnits > 0 ? 'decimal' : 'numeric'}
      placeholder={placeholder}
      leftAdornment={
        hideSymbol ? undefined : (
          <Text variant="body" tone="muted" weight="medium">
            {cur.symbol}
          </Text>
        )
      }
      {...rest}
    />
  );
}
