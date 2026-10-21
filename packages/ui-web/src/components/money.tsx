import { forwardRef, type HTMLAttributes } from 'react';
import { Money as MoneyValue, type MoneyFormatOptions, type MoneyJson } from '@pravah/kernel';
import { cn } from '../lib/cn';

export interface MoneyProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'>, MoneyFormatOptions {
  /** A kernel `Money` or its JSON form `{ amount: '12345', currency: 'INR' }` (minor units). */
  value: MoneyValue | MoneyJson;
  /** Colors negative amounts red and positive ones green. */
  signed?: boolean | undefined;
  /** Bigger, display-font rendering for totals. */
  emphasis?: 'default' | 'strong' | 'hero' | undefined;
}

function toMoney(value: MoneyValue | MoneyJson): MoneyValue {
  return value instanceof MoneyValue ? value : MoneyValue.fromJSON(value);
}

/** Renders a kernel `Money` through `Money.format()`: ₹1,00,000.00 with Indian grouping. */
export const Money = forwardRef<HTMLSpanElement, MoneyProps>(
  (
    {
      value,
      locale,
      codeInsteadOfSymbol,
      trimZeroFraction,
      signed,
      emphasis = 'default',
      className,
      ...props
    },
    ref,
  ) => {
    const money = toMoney(value);
    const options: MoneyFormatOptions = {
      ...(locale !== undefined ? { locale } : {}),
      ...(codeInsteadOfSymbol !== undefined ? { codeInsteadOfSymbol } : {}),
      ...(trimZeroFraction !== undefined ? { trimZeroFraction } : {}),
    };
    const text = money.format(options);
    return (
      <span
        ref={ref}
        className={cn(
          'tabular-nums',
          emphasis === 'strong' && 'font-semibold',
          emphasis === 'hero' && 'font-display text-3xl font-bold tracking-tight',
          signed && money.isNegative() && 'text-destructive',
          signed && money.isPositive() && 'text-success',
          className,
        )}
        data-currency={money.currency.code}
        {...props}
      >
        {signed && money.isPositive() ? '+' : ''}
        {text}
      </span>
    );
  },
);
Money.displayName = 'Money';
