import { asId } from '@pravah/kernel';
import { z } from 'zod';
import { type ExpenseProps } from '../../domain/expense';
import { type PayablesSummary } from '../../domain/payables';
import { type ExpenseCategoryTotal, type ProductFacts } from '../../domain/ports';
import { PAYMENT_METHODS } from '../../domain/types';
import {
  Big,
  BreakupJson,
  DateOnly,
  Timestamp,
  Unit,
  Uuid,
  breakupJson,
  dateOrNull,
  instant,
  iso,
  minor,
  money,
  toBreakup,
  totalsOf,
} from './rows-common';

export const ExpenseRowSchema = z.object({
  id: Uuid,
  organization_id: Uuid,
  number: z.string(),
  category_key: z.string(),
  description: z.string(),
  vendor_id: Uuid.nullable(),
  payee_name: z.string().nullable(),
  branch_id: Uuid.nullable(),
  at: Timestamp,
  currency: z.string().length(3),
  tax_rate_bp: z.number().int(),
  subtotal_minor: Big,
  tax_total_minor: Big,
  total_minor: Big,
  tax_breakup: BreakupJson,
  method: z.enum(PAYMENT_METHODS),
  paid_from_account_id: Uuid.nullable(),
  reference: z.string().nullable(),
  receipt_file_id: Uuid.nullable(),
  recurring_expense_id: Uuid.nullable(),
  occurrence_on: DateOnly.nullable(),
  created_at: Timestamp,
});
export type ExpenseRow = z.output<typeof ExpenseRowSchema>;

export function toExpense(row: ExpenseRow): ExpenseProps {
  return {
    id: asId(row.id),
    organizationId: asId(row.organization_id),
    number: row.number,
    categoryKey: row.category_key,
    description: row.description,
    vendorId: row.vendor_id === null ? null : asId(row.vendor_id),
    payeeName: row.payee_name,
    branchId: row.branch_id === null ? null : asId(row.branch_id),
    at: instant(row.at),
    currency: row.currency,
    taxRateBasisPoints: row.tax_rate_bp,
    totals: totalsOf(row.subtotal_minor, row.tax_total_minor, row.total_minor, row.currency),
    taxBreakup: toBreakup(row.tax_breakup),
    method: row.method,
    paidFromAccountId: row.paid_from_account_id === null ? null : asId(row.paid_from_account_id),
    reference: row.reference,
    receiptFileId: row.receipt_file_id === null ? null : asId(row.receipt_file_id),
    recurringExpenseId: row.recurring_expense_id === null ? null : asId(row.recurring_expense_id),
    occurrenceOn: dateOrNull(row.occurrence_on),
    createdAt: instant(row.created_at),
  };
}

/** `p_expense` of `purchasing_record_expense`. */
export function expensePayload(e: ExpenseProps): Record<string, unknown> {
  return {
    id: e.id,
    categoryKey: e.categoryKey,
    description: e.description,
    vendorId: e.vendorId,
    payeeName: e.payeeName,
    branchId: e.branchId,
    at: iso(e.at),
    currency: e.currency,
    taxRateBasisPoints: e.taxRateBasisPoints,
    subtotalMinor: minor(e.totals.subtotal),
    taxTotalMinor: minor(e.totals.taxTotal),
    totalMinor: minor(e.totals.total),
    taxBreakup: breakupJson(e.taxBreakup),
    method: e.method,
    paidFromAccountId: e.paidFromAccountId,
    reference: e.reference,
    receiptFileId: e.receiptFileId,
  };
}

export const ExpenseTotalsJson = z.array(
  z.object({
    categoryKey: z.string(),
    count: z.number().int(),
    amountMinor: Big,
    taxMinor: Big,
    totalMinor: Big,
    currency: z.string().length(3),
  }),
);

export function toExpenseTotals(rows: z.output<typeof ExpenseTotalsJson>): ExpenseCategoryTotal[] {
  return rows.map((r) => ({
    categoryKey: r.categoryKey,
    count: r.count,
    amount: money(r.amountMinor, r.currency),
    taxAmount: money(r.taxMinor, r.currency),
    total: money(r.totalMinor, r.currency),
  }));
}

export const PayablesSummaryJson = z.object({
  asOf: Timestamp,
  currency: z.string().length(3),
  openBillCount: z.number().int(),
  overdueBillCount: z.number().int(),
  outstandingMinor: Big,
  overdueMinor: Big,
  dueSoonMinor: Big,
  dueSoonDays: z.number().int(),
  aging: z.object({
    current: Big,
    days_1_30: Big,
    days_31_60: Big,
    days_61_90: Big,
    days_over_90: Big,
  }),
  vendors: z.array(
    z.object({
      vendorId: Uuid,
      vendorName: z.string(),
      billCount: z.number().int(),
      outstandingMinor: Big,
      overdueMinor: Big,
    }),
  ),
});

export function toPayablesSummary(json: z.output<typeof PayablesSummaryJson>): PayablesSummary {
  const m = (v: bigint) => money(v, json.currency);
  return {
    asOf: instant(json.asOf),
    currency: json.currency,
    openBillCount: json.openBillCount,
    overdueBillCount: json.overdueBillCount,
    outstanding: m(json.outstandingMinor),
    overdue: m(json.overdueMinor),
    dueSoon: m(json.dueSoonMinor),
    dueSoonDays: json.dueSoonDays,
    aging: {
      current: m(json.aging.current),
      days_1_30: m(json.aging.days_1_30),
      days_31_60: m(json.aging.days_31_60),
      days_61_90: m(json.aging.days_61_90),
      days_over_90: m(json.aging.days_over_90),
    },
    vendors: json.vendors.map((v) => ({
      vendorId: asId(v.vendorId),
      vendorName: v.vendorName,
      billCount: v.billCount,
      outstanding: m(v.outstandingMinor),
      overdue: m(v.overdueMinor),
    })),
  };
}

export const ProductFactsJson = z.array(
  z.object({
    productId: Uuid,
    variantId: Uuid,
    type: z.enum(['product', 'service']),
    name: z.string(),
    sku: z.string().nullable(),
    hsnSac: z.string().nullable(),
    unit: Unit,
    taxRateBasisPoints: z.number().int(),
    cessBasisPoints: z.number().int(),
    costMinor: Big.nullable(),
    currency: z.string().length(3),
  }),
);

export function toProductFacts(rows: z.output<typeof ProductFactsJson>): ProductFacts[] {
  return rows.map((r) => ({
    productId: asId(r.productId),
    variantId: asId(r.variantId),
    type: r.type,
    name: r.name,
    sku: r.sku,
    hsnSac: r.hsnSac,
    unit: r.unit,
    taxRateBasisPoints: r.taxRateBasisPoints,
    cessBasisPoints: r.cessBasisPoints,
    costPrice: r.costMinor === null ? null : money(r.costMinor, r.currency),
  }));
}
