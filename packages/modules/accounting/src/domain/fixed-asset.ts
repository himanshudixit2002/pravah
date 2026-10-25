import { Money, Percentage, err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { addMonths, endOfMonth, startOfMonth, type IsoDate } from './dates';
import { AccountingErrors } from './errors';
import {
  type AccountId,
  type DepreciationEntryId,
  type FixedAssetId,
  type JournalId,
  type PeriodId,
} from './ids';
import { compactLines, credit, debit, type JournalLineInput } from './journal-line';
import { fiscalYearBounds } from './period';

export const DEPRECIATION_METHODS = ['slm', 'wdv'] as const;
export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

export const FIXED_ASSET_STATUSES = ['active', 'disposed'] as const;
export type FixedAssetStatus = (typeof FIXED_ASSET_STATUSES)[number];

export const MAX_ASSET_LIFE_YEARS = 60;

export interface FixedAsset {
  readonly id: FixedAssetId;
  readonly organizationId: OrganizationId;
  readonly name: string;
  readonly assetAccountId: AccountId;
  readonly depreciationAccountId: AccountId;
  readonly accumulatedAccountId: AccountId;
  readonly cost: Money;
  readonly salvage: Money;
  readonly purchaseDate: IsoDate;
  readonly method: DepreciationMethod;
  readonly lifeYears: number;
  /** WDV rate in basis points; derived from the life when not supplied. */
  readonly rateBasisPoints: bigint | null;
  readonly status: FixedAssetStatus;
  readonly disposedAt: IsoDate | null;
  readonly disposalValue: Money | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface DepreciationEntry {
  readonly id: DepreciationEntryId;
  readonly organizationId: OrganizationId;
  readonly assetId: FixedAssetId;
  readonly periodId: PeriodId;
  readonly periodStart: IsoDate;
  readonly amount: Money;
  readonly journalId: JournalId;
  readonly createdAt: Date;
}

export interface DepreciationInput {
  readonly method: DepreciationMethod;
  readonly cost: Money;
  readonly salvage: Money;
  readonly lifeYears: number;
  readonly startDate: IsoDate;
  readonly fyStartMonth: number;
  readonly rateBasisPoints?: bigint | null | undefined;
}

export interface ScheduleEntry {
  readonly periodStart: IsoDate;
  readonly periodEnd: IsoDate;
  readonly fiscalYearLabel: string;
  readonly openingBookValue: Money;
  readonly depreciation: Money;
  readonly closingBookValue: Money;
}

export function validateFixedAssetTerms(input: DepreciationInput): Result<void> {
  if (!input.cost.isPositive()) return err(AccountingErrors.FixedAssetInvalid({ field: 'cost' }));
  if (input.salvage.isNegative() || input.salvage.greaterThan(input.cost))
    return err(AccountingErrors.FixedAssetInvalid({ field: 'salvage' }));
  if (
    !Number.isInteger(input.lifeYears) ||
    input.lifeYears < 1 ||
    input.lifeYears > MAX_ASSET_LIFE_YEARS
  )
    return err(AccountingErrors.FixedAssetInvalid({ field: 'lifeYears' }));
  if (
    input.rateBasisPoints != null &&
    (input.rateBasisPoints <= 0n || input.rateBasisPoints > 10_000n)
  )
    return err(AccountingErrors.FixedAssetInvalid({ field: 'rateBasisPoints' }));
  if (!Number.isInteger(input.fyStartMonth) || input.fyStartMonth < 1 || input.fyStartMonth > 12)
    return err(AccountingErrors.FixedAssetInvalid({ field: 'fyStartMonth' }));
  return ok();
}

/** Nominal residual used to derive a WDV rate when the salvage is zero (5% of cost). */
const NOMINAL_RESIDUAL_PERCENT = 5n;
const MAX_RATE_BP = 10_000n;

/**
 * WDV rate from the life: `1 - (residual / cost) ^ (1 / life)`, rounded to the nearest basis point
 * with exact integer arithmetic (no floating point near money). A zero salvage would give 100%, so
 * a nominal 5% residual is used for the derivation; the schedule still closes to the real salvage.
 *
 * With `R` the exact rate in basis points, `R >= k + 0.5` holds exactly when
 * `(20000 - 2k - 1)^life * cost >= residual * 20000^life`; the largest such `k`, plus one, is `R`
 * rounded half up. The predicate is monotone in `k`, so a binary search finds it.
 */
export function derivedWdvRateBasisPoints(cost: Money, salvage: Money, lifeYears: number): bigint {
  const residual = salvage.isPositive()
    ? salvage.amount
    : cost.multiplyRational(NOMINAL_RESIDUAL_PERCENT, 100n).amount;
  const n = BigInt(lifeYears);
  const scale = 2n * MAX_RATE_BP;
  const rhs = residual * scale ** n;
  const atOrAboveHalf = (k: bigint): boolean => (scale - 2n * k - 1n) ** n * cost.amount >= rhs;
  let lo = 0n;
  let hi = MAX_RATE_BP - 1n;
  let largest = -1n;
  while (lo <= hi) {
    const mid = (lo + hi) / 2n;
    if (atOrAboveHalf(mid)) {
      largest = mid;
      lo = mid + 1n;
    } else {
      hi = mid - 1n;
    }
  }
  const rounded = largest + 1n;
  return rounded < 1n ? 1n : rounded > MAX_RATE_BP ? MAX_RATE_BP : rounded;
}

interface MonthSlot {
  readonly start: IsoDate;
  readonly end: IsoDate;
  readonly fiscalYearLabel: string;
}

function monthSlots(startDate: IsoDate, months: number, fyStartMonth: number): MonthSlot[] {
  const first = startOfMonth(startDate);
  return Array.from({ length: months }, (_, i) => {
    const start = addMonths(first, i);
    return {
      start,
      end: endOfMonth(start),
      fiscalYearLabel: fiscalYearBounds(start, fyStartMonth).label,
    };
  });
}

function groupByFiscalYear(slots: readonly MonthSlot[]): MonthSlot[][] {
  const groups: MonthSlot[][] = [];
  for (const slot of slots) {
    const last = groups[groups.length - 1];
    if (last && last[0]?.fiscalYearLabel === slot.fiscalYearLabel) last.push(slot);
    else groups.push([slot]);
  }
  return groups;
}

/**
 * Month-by-month depreciation schedule. Pure and deterministic: total depreciation always equals
 * cost minus salvage, the book value never drops below salvage, and every paisa is allocated with
 * the largest-remainder method. SLM spreads evenly over `lifeYears * 12` months (pro-rata for a
 * mid-year start by construction); WDV applies the rate to each fiscal year's opening book value,
 * pro-rated by the months the asset was held in that year, and closes to salvage in the final year.
 */
export function depreciationSchedule(input: DepreciationInput): readonly ScheduleEntry[] {
  if (!validateFixedAssetTerms(input).ok) return [];
  const currency = input.cost.currency.code;
  const depreciable = input.cost.subtract(input.salvage);
  if (depreciable.isZero()) return [];
  const slots = monthSlots(input.startDate, input.lifeYears * 12, input.fyStartMonth);
  const years = groupByFiscalYear(slots);
  const rate =
    input.method === 'wdv'
      ? Percentage.fromBasisPoints(
          input.rateBasisPoints ??
            derivedWdvRateBasisPoints(input.cost, input.salvage, input.lifeYears),
        )
      : null;
  const entries: ScheduleEntry[] = [];
  let book = input.cost;
  const monthlySlm = depreciable.allocate(slots.map(() => 1));
  let slotIndex = 0;
  for (const [yearIndex, months] of years.entries()) {
    const remaining = book.subtract(input.salvage);
    let yearAmount: Money;
    if (rate === null) {
      yearAmount = Money.sum(monthlySlm.slice(slotIndex, slotIndex + months.length), currency);
    } else {
      yearAmount = Money.of(rate.applyTo(book.amount), currency).multiplyRational(
        BigInt(months.length),
        12n,
      );
    }
    const isLastYear = yearIndex === years.length - 1;
    if (isLastYear || yearAmount.greaterThan(remaining)) yearAmount = remaining;
    const perMonth = yearAmount.isZero()
      ? months.map(() => Money.zero(currency))
      : yearAmount.allocate(months.map(() => 1));
    for (const [i, slot] of months.entries()) {
      const amount = perMonth[i] ?? Money.zero(currency);
      const closing = book.subtract(amount);
      entries.push({
        periodStart: slot.start,
        periodEnd: slot.end,
        fiscalYearLabel: slot.fiscalYearLabel,
        openingBookValue: book,
        depreciation: amount,
        closingBookValue: closing,
      });
      book = closing;
    }
    slotIndex += months.length;
  }
  return entries;
}

export function scheduleFor(asset: FixedAsset, fyStartMonth: number): readonly ScheduleEntry[] {
  return depreciationSchedule({
    method: asset.method,
    cost: asset.cost,
    salvage: asset.salvage,
    lifeYears: asset.lifeYears,
    startDate: asset.purchaseDate,
    fyStartMonth,
    rateBasisPoints: asset.rateBasisPoints,
  });
}

/** Idempotency key of one month's depreciation posting. */
export function depreciationSourceId(assetId: FixedAssetId, periodStart: IsoDate): string {
  return `${assetId}:${periodStart}`;
}

export function disposeAsset(
  asset: FixedAsset,
  input: { readonly at: IsoDate; readonly value: Money; readonly now: Date },
): Result<FixedAsset> {
  if (asset.status === 'disposed')
    return err(AccountingErrors.FixedAssetDisposed({ assetId: asset.id }));
  if (input.value.isNegative())
    return err(AccountingErrors.FixedAssetInvalid({ field: 'disposalValue' }));
  if (input.at < asset.purchaseDate)
    return err(
      AccountingErrors.FixedAssetInvalid({ field: 'disposedAt', reason: 'before purchase' }),
    );
  return ok({
    ...asset,
    status: 'disposed',
    disposedAt: input.at,
    disposalValue: input.value,
    updatedAt: input.now,
    version: asset.version + 1,
  });
}

export interface DisposalEntryInput {
  readonly asset: FixedAsset;
  /** Depreciation recorded for the asset so far (sum of its depreciation entries). */
  readonly accumulated: Money;
  /** Sale or scrap value received; zero when the asset is written off. */
  readonly proceeds: Money;
  /** Bank or cash ledger account the proceeds went into; required when proceeds are positive. */
  readonly proceedsAccountId: AccountId | null;
  /** Profit / Loss on Sale of Assets. */
  readonly gainLossAccountId: AccountId;
}

/**
 * Derecognition entry: Dr proceeds, Dr accumulated depreciation, Cr the asset at cost, and the
 * difference between proceeds and book value to Profit / Loss on Sale of Assets (a gain is a
 * credit, a loss a debit).
 */
export function disposalLines(input: DisposalEntryInput): Result<readonly JournalLineInput[]> {
  const { asset, accumulated, proceeds } = input;
  if (proceeds.isNegative())
    return err(AccountingErrors.FixedAssetInvalid({ field: 'disposalValue' }));
  if (accumulated.isNegative() || accumulated.greaterThan(asset.cost))
    return err(AccountingErrors.FixedAssetInvalid({ field: 'accumulated' }));
  if (proceeds.isPositive() && input.proceedsAccountId === null)
    return err(AccountingErrors.FixedAssetInvalid({ field: 'proceedsAccountId' }));
  const bookValue = asset.cost.subtract(accumulated);
  const gain = proceeds.subtract(bookValue);
  return ok(
    compactLines([
      ...(input.proceedsAccountId === null ? [] : [debit(input.proceedsAccountId, proceeds)]),
      debit(asset.accumulatedAccountId, accumulated),
      credit(asset.assetAccountId, asset.cost),
      credit(input.gainLossAccountId, gain),
    ]),
  );
}
