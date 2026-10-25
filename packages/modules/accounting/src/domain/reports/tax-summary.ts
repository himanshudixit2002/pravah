import { Money } from '@pravah/kernel';
import { TAX_TYPES, type TaxType } from '../account-mapping';
import { type AccountId } from '../ids';
import { type LedgerEntry } from './types';

export const TAX_DIRECTIONS = ['output', 'input'] as const;
export type TaxDirection = (typeof TAX_DIRECTIONS)[number];

export interface TaxSummaryRow {
  readonly direction: TaxDirection;
  /** `null` when the posting carried no tax type (for example GST on an expense receipt). */
  readonly taxType: TaxType | null;
  readonly rateBasisPoints: bigint | null;
  /** Output: credits minus debits on output accounts. Input: debits minus credits on input credit. */
  readonly amount: Money;
}

export interface TaxSummary {
  readonly rows: readonly TaxSummaryRow[];
  readonly output: Money;
  readonly input: Money;
  /** Output minus input: positive is payable, negative is credit carried forward. */
  readonly netPayable: Money;
}

export interface TaxAccounts {
  readonly output: ReadonlySet<AccountId>;
  readonly input: ReadonlySet<AccountId>;
}

const TYPE_ORDER = new Map<string, number>(TAX_TYPES.map((t, i) => [t, i]));

function rowKey(direction: TaxDirection, type: TaxType | null, rate: bigint | null): string {
  return `${direction}|${type ?? ''}|${rate === null ? '' : rate.toString()}`;
}

/**
 * The ledger's view of GST for a period: tax charged on sales (output) and credit taken on purchases
 * (input), split by tax type and rate as the posting rules tagged them, and the net payable. The
 * filing-format GSTR summaries come from the tax module; this report proves the books agree.
 */
export function buildTaxSummary(
  entries: readonly LedgerEntry[],
  accounts: TaxAccounts,
  currency: string,
): TaxSummary {
  const rows = new Map<string, TaxSummaryRow>();
  for (const entry of entries) {
    const direction: TaxDirection | null = accounts.output.has(entry.accountId)
      ? 'output'
      : accounts.input.has(entry.accountId)
        ? 'input'
        : null;
    if (direction === null) continue;
    const signed =
      direction === 'output'
        ? entry.credit.subtract(entry.debit)
        : entry.debit.subtract(entry.credit);
    const key = rowKey(direction, entry.taxType, entry.taxRateBasisPoints);
    const prior = rows.get(key);
    rows.set(key, {
      direction,
      taxType: entry.taxType,
      rateBasisPoints: entry.taxRateBasisPoints,
      amount: prior === undefined ? signed : prior.amount.add(signed),
    });
  }
  const sorted = [...rows.values()].sort(
    (a, b) =>
      TAX_DIRECTIONS.indexOf(a.direction) - TAX_DIRECTIONS.indexOf(b.direction) ||
      (TYPE_ORDER.get(a.taxType ?? '') ?? TAX_TYPES.length) -
        (TYPE_ORDER.get(b.taxType ?? '') ?? TAX_TYPES.length) ||
      Number((a.rateBasisPoints ?? -1n) - (b.rateBasisPoints ?? -1n)),
  );
  const total = (direction: TaxDirection) =>
    Money.sum(
      sorted.filter((r) => r.direction === direction).map((r) => r.amount),
      currency,
    );
  const output = total('output');
  const input = total('input');
  return { rows: sorted, output, input, netPayable: output.subtract(input) };
}
