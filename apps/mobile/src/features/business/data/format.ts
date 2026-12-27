import { Money, Quantity, isUnitCode, type MoneyJson } from '@pravah/kernel';
import { useTranslation } from 'react-i18next';

/**
 * Display helpers for business screens. Money goes through the kernel formatter (Indian grouping
 * for en-IN and hi-IN); dates use `Intl` in the organization's timezone, so a branch in Kolkata
 * and a manager travelling see the same day.
 */

export function moneyOf(json: MoneyJson): Money {
  return Money.fromJSON(json);
}

export function formatMoney(value: Money | MoneyJson, locale: string): string {
  return (value instanceof Money ? value : Money.fromJSON(value)).format({ locale });
}

export function formatDateTime(iso: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}

export function formatDate(iso: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(new Date(iso));
}

export function formatTime(iso: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(new Date(iso));
}

/** "2.5 kg", "3 pcs": a decimal-string quantity with its unit, trailing zeros dropped. */
export function quantityLabel(quantity: string, unit: string): string {
  const trimmed = quantity.includes('.') ? quantity.replace(/\.?0+$/, '') : quantity;
  return `${trimmed} ${unit}`;
}

/** A kernel quantity as the decimal string the APIs take ("1.5"). */
export function quantityString(quantity: Quantity): string {
  return quantity.toDecimalString();
}

/** Parses a typed quantity ("1.5") in a unit; null when it is not a positive decimal. */
export function parseQuantity(text: string, unit: string): Quantity | null {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(trimmed) || !isUnitCode(unit)) return null;
  const quantity = Quantity.of(trimmed, unit);
  return quantity.scaled > 0n ? quantity : null;
}

/** The app language for formatters (`en-IN` or `hi-IN`). */
export function useLocale(): string {
  return useTranslation().i18n.language;
}
