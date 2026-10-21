'use client';

import { forwardRef, useId, type ChangeEvent } from 'react';
import { Phone } from '@pravah/kernel';
import { cn } from '../lib/cn';
import { Input, type InputProps } from './input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface PhoneCountry {
  code: string;
  dialCode: string;
  label: string;
  flag?: string | undefined;
  /** Max national digits; India is 10. */
  nationalLength: number;
}

export const DEFAULT_PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { code: 'IN', dialCode: '91', label: 'India', flag: '🇮🇳', nationalLength: 10 },
  { code: 'AE', dialCode: '971', label: 'United Arab Emirates', flag: '🇦🇪', nationalLength: 9 },
  { code: 'SG', dialCode: '65', label: 'Singapore', flag: '🇸🇬', nationalLength: 8 },
  { code: 'GB', dialCode: '44', label: 'United Kingdom', flag: '🇬🇧', nationalLength: 10 },
  { code: 'US', dialCode: '1', label: 'United States', flag: '🇺🇸', nationalLength: 10 },
];

export interface PhoneInputProps extends Omit<
  InputProps,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'prefix' | 'inputMode'
> {
  /** E.164 ("+919876543210") or `null`. */
  value: string | null;
  onValueChange: (e164: string | null, meta: { valid: boolean; country: string }) => void;
  countries?: readonly PhoneCountry[] | undefined;
  defaultCountry?: string | undefined;
  countryLabel?: string | undefined;
}

const DEFAULT_COUNTRY_LABEL = 'Country code';

function splitValue(
  value: string | null,
  countries: readonly PhoneCountry[],
  fallback: string,
): { country: PhoneCountry; national: string } {
  const fallbackCountry =
    countries.find((c) => c.code === fallback) ?? countries[0] ?? DEFAULT_PHONE_COUNTRIES[0];
  if (!fallbackCountry) throw new Error('PhoneInput needs at least one country');
  if (!value) return { country: fallbackCountry, national: '' };
  const digits = value.replace(/\D/g, '');
  const match = [...countries]
    .sort((a, b) => b.dialCode.length - a.dialCode.length)
    .find((c) => digits.startsWith(c.dialCode));
  if (!match) return { country: fallbackCountry, national: digits };
  return { country: match, national: digits.slice(match.dialCode.length) };
}

function formatNational(national: string, country: PhoneCountry): string {
  if (country.code === 'IN' && national.length > 5)
    return `${national.slice(0, 5)} ${national.slice(5)}`;
  return national;
}

/** +91-first phone field. Emits E.164 and validity (India uses the kernel `Phone` rules). */
export const PhoneInput = forwardRef<HTMLInputElement, PhoneInputProps>(
  (
    {
      value,
      onValueChange,
      countries = DEFAULT_PHONE_COUNTRIES,
      defaultCountry = 'IN',
      countryLabel = DEFAULT_COUNTRY_LABEL,
      className,
      disabled,
      invalid,
      id,
      ...props
    },
    ref,
  ) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const { country, national } = splitValue(value, countries, defaultCountry);

    const emit = (nextCountry: PhoneCountry, nextNational: string) => {
      if (nextNational === '') {
        onValueChange(null, { valid: false, country: nextCountry.code });
        return;
      }
      const e164 = `+${nextCountry.dialCode}${nextNational}`;
      const valid =
        nextCountry.code === 'IN'
          ? Phone.isValid(e164, 'IN')
          : nextNational.length === nextCountry.nationalLength;
      onValueChange(e164, { valid, country: nextCountry.code });
    };

    const onChange = (event: ChangeEvent<HTMLInputElement>) => {
      const digits = event.target.value.replace(/\D/g, '').slice(0, country.nationalLength);
      emit(country, digits);
    };

    return (
      <div className={cn('flex w-full gap-2', className)}>
        <Select
          value={country.code}
          onValueChange={(code) => {
            const next = countries.find((c) => c.code === code);
            if (next) emit(next, national.slice(0, next.nationalLength));
          }}
          disabled={disabled}
        >
          <SelectTrigger aria-label={countryLabel} className="w-28 shrink-0">
            <SelectValue>
              <span className="inline-flex items-center gap-1.5">
                {country.flag ? <span aria-hidden="true">{country.flag}</span> : null}+
                {country.dialCode}
              </span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {countries.map((item) => (
              <SelectItem key={item.code} value={item.code}>
                <span className="inline-flex items-center gap-2">
                  {item.flag ? <span aria-hidden="true">{item.flag}</span> : null}
                  {item.label} <span className="text-muted-foreground">+{item.dialCode}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          ref={ref}
          id={inputId}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={formatNational(national, country)}
          onChange={onChange}
          disabled={disabled}
          invalid={invalid}
          className="tabular-nums"
          {...props}
        />
      </div>
    );
  },
);
PhoneInput.displayName = 'PhoneInput';
