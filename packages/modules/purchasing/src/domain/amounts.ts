import { Money, Quantity, type UnitCode } from '@pravah/kernel';
import { type DocumentSeries } from './types';

/** `Quantity.scaled` is the value times 1000. */
export const QUANTITY_FACTOR = 1000n;

/**
 * Value of a quantity at a unit cost, rounded half-up to the paisa: the same rule accounting uses
 * when it posts `GoodsReceived` and inventory uses for movements, so all three agree.
 */
export function lineValue(unitCost: Money, quantity: Quantity): Money {
  return unitCost.multiplyRational(quantity.scaled, QUANTITY_FACTOR);
}

export function sumMoney(items: readonly Money[], currency: string): Money {
  return items.reduce((acc, item) => acc.add(item), Money.zero(currency));
}

export function sumQuantities(items: readonly Quantity[], unit: UnitCode): Quantity {
  return items.reduce((acc, item) => acc.add(item), Quantity.zero(unit));
}

/** `PO/2026-27/0001`, the format of the foundation's `app.next_document_number`. */
export function documentNumber(
  series: DocumentSeries,
  fiscalYear: string,
  sequence: number,
): string {
  return `${series}/${fiscalYear}/${String(sequence).padStart(4, '0')}`;
}

/** The smaller of two quantities in the same unit. */
export function minQuantity(a: Quantity, b: Quantity): Quantity {
  return a.compare(b) <= 0 ? a : b;
}
