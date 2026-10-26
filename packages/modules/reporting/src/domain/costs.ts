import { type OrganizationId } from '@pravah/kernel';
import { type LocalDate } from './local-date';

/**
 * Daily cost measures of one organization (`rm_daily_expenses`). Costs carry no branch in their
 * events, so they are organization-level: branch-scoped dashboards do not show expenses or profit.
 * All amounts are before tax, like the revenue they are compared with.
 */
export interface CostMeasures {
  /** `ExpenseRecorded.amount` (net of the GST input in `taxAmount`, as accounting posts it). */
  readonly expenses: bigint;
  readonly expenseTax: bigint;
  /** Vendor bill lines of kind `expense`. */
  readonly billExpenses: bigint;
  /** Vendor bill lines of kind `inventory`: stock bought, not yet a cost. */
  readonly purchases: bigint;
  /** Cost of goods sold (`InventoryIssued` for invoices and orders). */
  readonly cogs: bigint;
  /** Prize stock handed over (`InventoryIssued` with source `prize`). */
  readonly promoCost: bigint;
}

export function emptyCostMeasures(): CostMeasures {
  return { expenses: 0n, expenseTax: 0n, billExpenses: 0n, purchases: 0n, cogs: 0n, promoCost: 0n };
}

export function addCostMeasures(left: CostMeasures, right: CostMeasures): CostMeasures {
  return {
    expenses: left.expenses + right.expenses,
    expenseTax: left.expenseTax + right.expenseTax,
    billExpenses: left.billExpenses + right.billExpenses,
    purchases: left.purchases + right.purchases,
    cogs: left.cogs + right.cogs,
    promoCost: left.promoCost + right.promoCost,
  };
}

/** Operating expenses shown on the dashboard: expenses, expense bills and promotional stock. */
export function operatingExpenses(m: CostMeasures): bigint {
  return m.expenses + m.billExpenses + m.promoCost;
}

export interface ExpenseDelta {
  readonly organizationId: OrganizationId;
  readonly day: LocalDate;
  readonly currency: string;
  readonly measures: CostMeasures;
}

export function expenseDelta(
  organizationId: OrganizationId,
  day: LocalDate,
  currency: string,
  measures: Partial<CostMeasures>,
): ExpenseDelta {
  return { organizationId, day, currency, measures: { ...emptyCostMeasures(), ...measures } };
}

export const BILL_LINE_KINDS = ['inventory', 'expense', 'asset'] as const;
export type BillLineKind = (typeof BILL_LINE_KINDS)[number];

/** Splits a vendor bill's lines into expenses and stock purchases; assets are capital, not cost. */
export function billCostMeasures(
  lines: readonly { readonly kind: BillLineKind; readonly taxableAmount: bigint }[],
): Partial<CostMeasures> {
  let billExpenses = 0n;
  let purchases = 0n;
  for (const line of lines) {
    if (line.kind === 'expense') billExpenses += line.taxableAmount;
    if (line.kind === 'inventory') purchases += line.taxableAmount;
  }
  return { billExpenses, purchases };
}

// -----------------------------------------------------------------------------------------------
// Vendor bills (payables ageing)
// -----------------------------------------------------------------------------------------------

export interface BillRecord {
  readonly vendorId: string;
  readonly day: LocalDate;
  readonly dueDay: LocalDate | null;
  readonly total: bigint;
  readonly currency: string;
}

export type BillChange =
  | {
      readonly kind: 'recorded';
      readonly organizationId: OrganizationId;
      readonly billId: string;
      readonly record: BillRecord;
    }
  | {
      readonly kind: 'paid';
      readonly organizationId: OrganizationId;
      readonly billId: string;
      readonly amount: bigint;
    };

/** A bill as reporting knows it; a payment may arrive before the bill itself (`record` null). */
export interface BillFactState {
  readonly organizationId: OrganizationId;
  readonly billId: string;
  readonly record: BillRecord | null;
  readonly paid: bigint;
}

export function applyBillChange(state: BillFactState | null, change: BillChange): BillFactState {
  const base = state ?? {
    organizationId: change.organizationId,
    billId: change.billId,
    record: null,
    paid: 0n,
  };
  return change.kind === 'recorded'
    ? { ...base, record: base.record ?? change.record }
    : { ...base, paid: base.paid + change.amount };
}

export function billOutstanding(state: BillFactState): bigint {
  if (state.record === null) return 0n;
  const outstanding = state.record.total - state.paid;
  return outstanding > 0n ? outstanding : 0n;
}
