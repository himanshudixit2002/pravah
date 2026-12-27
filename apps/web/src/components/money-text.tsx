import { type MoneyJson } from '@pravah/kernel';
import { Money } from '@pravah/ui-web/components/money';
import { useLocale } from 'next-intl';

export interface MoneyTextProps {
  /** Minor units as a string plus the currency, the contract shape of every module DTO. */
  readonly value: MoneyJson;
  readonly emphasis?: 'default' | 'strong' | 'hero';
  /** Colors negatives red and positives green with a leading "+". */
  readonly signed?: boolean;
  readonly trimZeroFraction?: boolean;
  readonly className?: string;
}

/**
 * Money in the request's language with Indian grouping (₹1,00,000.00), through the kernel's
 * `Money.format()`. Works in Server and Client Components; never format money by hand.
 */
export function MoneyText({
  value,
  emphasis,
  signed,
  trimZeroFraction,
  className,
}: MoneyTextProps) {
  const locale = useLocale();
  return (
    <Money
      value={value}
      locale={locale}
      emphasis={emphasis}
      signed={signed}
      {...(trimZeroFraction === undefined ? {} : { trimZeroFraction })}
      className={className}
    />
  );
}
