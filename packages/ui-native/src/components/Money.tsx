import { Money as KernelMoney, type MoneyFormatOptions, type MoneyJson } from '@pravah/kernel';
import { Text, type TextProps } from './Text';

export interface MoneyProps extends Omit<TextProps, 'children'>, MoneyFormatOptions {
  readonly value: KernelMoney | MoneyJson;
  /** Prefix a "+" to positive amounts, for ledgers and wallets. */
  readonly signed?: boolean;
}

/** Renders money through the kernel formatter so every screen agrees on grouping and symbols. */
export function Money({
  value,
  locale,
  codeInsteadOfSymbol,
  trimZeroFraction,
  signed = false,
  variant = 'body',
  weight = 'semibold',
  accessibilityLabel,
  ...rest
}: MoneyProps) {
  const money = value instanceof KernelMoney ? value : KernelMoney.fromJSON(value);
  const options: MoneyFormatOptions = {
    ...(locale !== undefined ? { locale } : {}),
    ...(codeInsteadOfSymbol !== undefined ? { codeInsteadOfSymbol } : {}),
    ...(trimZeroFraction !== undefined ? { trimZeroFraction } : {}),
  };
  const formatted = money.format(options);
  const shown = signed && money.isPositive() ? `+${formatted}` : formatted;
  return (
    <Text
      variant={variant}
      weight={weight}
      accessibilityLabel={accessibilityLabel ?? shown}
      {...rest}
    >
      {shown}
    </Text>
  );
}
