import { type BranchId, type OrganizationId } from '@pravah/kernel';
import { type LocalDate } from './local-date';

/**
 * The additive measures of one `rm_daily_sales` row. Every projection that touches daily sales
 * produces a signed set of these, so applying, reversing and re-attributing are the same addition.
 * Money is in minor units of the row's currency.
 */
export interface SalesMeasures {
  readonly invoiceCount: number;
  readonly subtotal: bigint;
  readonly discount: bigint;
  readonly tax: bigint;
  readonly total: bigint;
  readonly creditNotes: bigint;
  /** The credit notes' value before tax, so profit compares like with like. */
  readonly creditNotesTaxable: bigint;
  readonly collected: bigint;
  readonly collectedByMethod: Readonly<Record<string, bigint>>;
  readonly refunds: bigint;
  readonly orderCount: number;
  readonly orderValue: bigint;
}

export function emptyMeasures(): SalesMeasures {
  return {
    invoiceCount: 0,
    subtotal: 0n,
    discount: 0n,
    tax: 0n,
    total: 0n,
    creditNotes: 0n,
    creditNotesTaxable: 0n,
    collected: 0n,
    collectedByMethod: {},
    refunds: 0n,
    orderCount: 0,
    orderValue: 0n,
  };
}

function addMethods(
  left: Readonly<Record<string, bigint>>,
  right: Readonly<Record<string, bigint>>,
  sign: 1 | -1,
): Record<string, bigint> {
  const out: Record<string, bigint> = { ...left };
  for (const [method, amount] of Object.entries(right)) {
    out[method] = (out[method] ?? 0n) + (sign === 1 ? amount : -amount);
  }
  return out;
}

/** `left + sign × right`, field by field. */
export function addMeasures(
  left: SalesMeasures,
  right: SalesMeasures,
  sign: 1 | -1 = 1,
): SalesMeasures {
  const s = BigInt(sign);
  return {
    invoiceCount: left.invoiceCount + sign * right.invoiceCount,
    subtotal: left.subtotal + s * right.subtotal,
    discount: left.discount + s * right.discount,
    tax: left.tax + s * right.tax,
    total: left.total + s * right.total,
    creditNotes: left.creditNotes + s * right.creditNotes,
    creditNotesTaxable: left.creditNotesTaxable + s * right.creditNotesTaxable,
    collected: left.collected + s * right.collected,
    collectedByMethod: addMethods(left.collectedByMethod, right.collectedByMethod, sign),
    refunds: left.refunds + s * right.refunds,
    orderCount: left.orderCount + sign * right.orderCount,
    orderValue: left.orderValue + s * right.orderValue,
  };
}

/** Net sales: invoiced value minus credit notes. */
export function netSales(m: SalesMeasures): bigint {
  return m.total - m.creditNotes;
}

/** Sales before tax, net of discounts and credit notes: the revenue line of an operating profit. */
export function netTaxableSales(m: SalesMeasures): bigint {
  return m.subtotal - m.discount - m.creditNotesTaxable;
}

/** Where a daily-sales delta lands. */
export interface DailySalesKey {
  readonly organizationId: OrganizationId;
  readonly branchId: BranchId | null;
  readonly day: LocalDate;
  readonly currency: string;
}

export interface DailySalesDelta extends DailySalesKey {
  readonly measures: SalesMeasures;
}
