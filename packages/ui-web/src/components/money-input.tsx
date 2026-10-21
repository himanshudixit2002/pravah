'use client';

import { forwardRef, useState, type ChangeEvent, type FocusEvent } from 'react';
import { Currency } from '@pravah/kernel';
import { cn } from '../lib/cn';
import {
  formatMoneyDraft,
  groupingForLocale,
  minorUnitsToMoneyDraft,
  moneyDraftToMinorUnits,
  sanitizeMoneyDraft,
  type MoneyDraft,
} from '../lib/number-format';
import { Input, type InputProps } from './input';

export interface MoneyInputProps extends Omit<
  InputProps,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'prefix' | 'inputMode'
> {
  /** Minor units as a string ("12345" = ₹123.45) or `null` when empty. */
  value: string | null;
  onValueChange: (minorUnits: string | null) => void;
  /** ISO 4217 code; decides the symbol and decimal places. */
  currency?: string | undefined;
  /** Grouping style follows the locale (Indian lakh/crore by default). */
  locale?: string | undefined;
  /** Pads to full minor units on blur: "12" -> "12.00". */
  padOnBlur?: boolean | undefined;
}

function draftsEqual(a: MoneyDraft, b: MoneyDraft): boolean {
  return a.integer === b.integer && a.fraction === b.fraction;
}

/**
 * Rupee field that groups digits as you type (1,23,456.50) and reports minor units so no float ever
 * touches money. Keeps the user's partial input ("12.") while typing and normalises on blur.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      onValueChange,
      currency = 'INR',
      locale,
      padOnBlur = true,
      className,
      onBlur,
      onFocus,
      ...props
    },
    ref,
  ) => {
    const currencyDef = Currency.get(currency);
    const minorUnits = currencyDef.minorUnits;
    const style = groupingForLocale(locale);
    const external = minorUnitsToMoneyDraft(value, minorUnits);
    const [editing, setEditing] = useState<{ draft: MoneyDraft; minor: string | null } | null>(
      null,
    );
    // While focused the local draft wins (it may hold a trailing "." the minor units cannot express);
    // once the external value diverges from what we reported, the parent has changed it.
    const draft = editing?.minor === value ? editing.draft : external;
    const display = formatMoneyDraft(draft, style);

    const onChange = (event: ChangeEvent<HTMLInputElement>) => {
      const next = sanitizeMoneyDraft(event.target.value, minorUnits);
      const minor = moneyDraftToMinorUnits(next, minorUnits);
      setEditing({ draft: next, minor });
      if (minor !== value) onValueChange(minor);
    };

    const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
      if (editing) {
        const normalised = minorUnitsToMoneyDraft(editing.minor, minorUnits);
        const padded: MoneyDraft =
          padOnBlur && editing.minor !== null && minorUnits > 0
            ? {
                integer: normalised.integer,
                fraction: (normalised.fraction ?? '').padEnd(minorUnits, '0'),
              }
            : normalised;
        setEditing(
          draftsEqual(padded, editing.draft) ? editing : { draft: padded, minor: editing.minor },
        );
      }
      onBlur?.(event);
    };

    return (
      <Input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={display}
        onChange={onChange}
        onFocus={(event) => {
          setEditing({ draft: external, minor: value });
          onFocus?.(event);
        }}
        onBlur={handleBlur}
        prefix={<span className="font-medium text-foreground">{currencyDef.symbol}</span>}
        className={cn('tabular-nums', className)}
        data-minor-units={value ?? ''}
        {...props}
      />
    );
  },
);
MoneyInput.displayName = 'MoneyInput';
