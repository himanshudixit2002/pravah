import { deltaBasisPoints, directionOf, type Direction } from './comparison';
import { operatingExpenses, type CostMeasures } from './costs';
import { type LocalDate } from './local-date';
import { netSales, netTaxableSales, type SalesMeasures } from './measures';

/** The dashboard KPI cards, in display order. */
export const KPI_KEYS = [
  'sales',
  'collections',
  'expenses',
  'profit',
  'cashAndBank',
  'receivables',
  'payables',
  'invoices',
  'newCustomers',
] as const;
export type KpiKey = (typeof KPI_KEYS)[number];

export type KpiUnit = 'money' | 'count';

/**
 * Why a card has no value: organization-level metrics are hidden from branch-scoped views, the
 * cash position needs accounting wired in, and balances need an ageing snapshot to exist.
 */
export const KPI_UNAVAILABLE_REASONS = ['branch_scope', 'no_source', 'no_snapshot'] as const;
export type KpiUnavailableReason = (typeof KPI_UNAVAILABLE_REASONS)[number];

/** Totals of one date range. `costs` and `newCustomers` are `null` for branch scopes. */
export interface KpiTotals {
  readonly sales: SalesMeasures;
  readonly costs: CostMeasures | null;
  readonly newCustomers: number | null;
}

export interface KpiSeriesPoint {
  readonly day: LocalDate;
  readonly netSales: bigint;
  readonly collected: bigint;
  readonly invoiceCount: number;
}

/** A balance at the end of the current and of the previous range (`null`: not known). */
export interface BalancePair {
  readonly current: bigint | null;
  readonly previous: bigint | null;
}

export interface KpiCard {
  readonly key: KpiKey;
  readonly unit: KpiUnit;
  readonly value: bigint | null;
  readonly previous: bigint | null;
  readonly deltaBasisPoints: bigint | null;
  readonly direction: Direction | null;
  readonly sparkline: readonly bigint[];
  readonly unavailableReason: KpiUnavailableReason | null;
}

export interface KpiInputs {
  readonly current: KpiTotals;
  readonly previous: KpiTotals;
  /** One point per day of the current range, oldest first. */
  readonly series: readonly KpiSeriesPoint[];
  /** False for branch scopes: costs, balances and customers are organization-level. */
  readonly organizationLevel: boolean;
  readonly receivables: BalancePair;
  readonly payables: BalancePair;
  /** `null` when no cash-position source (accounting) is wired into the composition root. */
  readonly cash: BalancePair | null;
}

/** Operating profit: sales before tax, net of credit notes, minus COGS and operating expenses. */
export function operatingProfit(sales: SalesMeasures, costs: CostMeasures): bigint {
  return netTaxableSales(sales) - costs.cogs - operatingExpenses(costs);
}

function card(
  key: KpiKey,
  unit: KpiUnit,
  value: bigint,
  previous: bigint | null,
  sparkline: readonly bigint[] = [],
): KpiCard {
  return {
    key,
    unit,
    value,
    previous,
    deltaBasisPoints: previous === null ? null : deltaBasisPoints(value, previous),
    direction: previous === null ? null : directionOf(value, previous),
    sparkline,
    unavailableReason: null,
  };
}

function unavailable(key: KpiKey, unit: KpiUnit, reason: KpiUnavailableReason): KpiCard {
  return {
    key,
    unit,
    value: null,
    previous: null,
    deltaBasisPoints: null,
    direction: null,
    sparkline: [],
    unavailableReason: reason,
  };
}

function balanceCard(key: KpiKey, pair: BalancePair, organizationLevel: boolean): KpiCard {
  if (!organizationLevel) return unavailable(key, 'money', 'branch_scope');
  if (pair.current === null) return unavailable(key, 'money', 'no_snapshot');
  return card(key, 'money', pair.current, pair.previous);
}

function costCard(
  key: 'expenses' | 'profit',
  inputs: KpiInputs,
  measure: (sales: SalesMeasures, costs: CostMeasures) => bigint,
): KpiCard {
  const { current, previous } = inputs;
  if (!inputs.organizationLevel || current.costs === null || previous.costs === null) {
    return unavailable(key, 'money', 'branch_scope');
  }
  return card(
    key,
    'money',
    measure(current.sales, current.costs),
    measure(previous.sales, previous.costs),
  );
}

/** Builds every card with its previous value, change and sparkline. */
export function assembleKpiCards(inputs: KpiInputs): KpiCard[] {
  const { current, previous, series } = inputs;
  const customers =
    inputs.organizationLevel && current.newCustomers !== null && previous.newCustomers !== null
      ? card('newCustomers', 'count', BigInt(current.newCustomers), BigInt(previous.newCustomers))
      : unavailable('newCustomers', 'count', 'branch_scope');
  const cash =
    inputs.cash === null
      ? unavailable('cashAndBank', 'money', 'no_source')
      : balanceCard('cashAndBank', inputs.cash, inputs.organizationLevel);
  return [
    card(
      'sales',
      'money',
      netSales(current.sales),
      netSales(previous.sales),
      series.map((p) => p.netSales),
    ),
    card(
      'collections',
      'money',
      current.sales.collected,
      previous.sales.collected,
      series.map((p) => p.collected),
    ),
    costCard('expenses', inputs, (_sales, costs) => operatingExpenses(costs)),
    costCard('profit', inputs, operatingProfit),
    cash,
    balanceCard('receivables', inputs.receivables, inputs.organizationLevel),
    balanceCard('payables', inputs.payables, inputs.organizationLevel),
    card(
      'invoices',
      'count',
      BigInt(current.sales.invoiceCount),
      BigInt(previous.sales.invoiceCount),
      series.map((p) => BigInt(p.invoiceCount)),
    ),
    customers,
  ];
}
