import { CommonErrors, err, ok, type OrganizationId, type Result } from '@pravah/kernel';
import { InventoryErrors } from './errors';
import { INVENTORY_LIMITS, type BatchId, type VariantId } from './types';

/** A lot of one variant: optional expiry (FEFO) and manufacturing dates, unique number per variant. */
export interface Batch {
  readonly id: BatchId;
  readonly organizationId: OrganizationId;
  readonly variantId: VariantId;
  readonly batchNumber: string;
  /** ISO calendar date (`YYYY-MM-DD`); null when the lot does not expire. */
  readonly expiryDate: string | null;
  readonly manufacturedDate: string | null;
  /** Unit cost of the receipt that created the batch, for reference. */
  readonly unitCost: bigint | null;
  readonly createdAt: Date;
}

/** Batch details a receipt may carry instead of an existing batch id. */
export interface BatchInput {
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly manufacturedDate: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Calendar date of an instant in UTC; expiry comparisons use UTC dates on both sides. */
export function isoDate(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`);
  return Math.round(ms / 86_400_000);
}

export function addDays(date: string, days: number): string {
  return isoDate(new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000));
}

export function isExpired(expiryDate: string | null, today: string): boolean {
  return expiryDate !== null && expiryDate < today;
}

export function validateBatchInput(input: BatchInput): Result<BatchInput> {
  const batchNumber = input.batchNumber.trim();
  if (batchNumber.length === 0 || batchNumber.length > INVENTORY_LIMITS.maxBatchNumberLength) {
    return err(CommonErrors.ValidationFailed({ field: 'batchNumber' }));
  }
  for (const [field, value] of [
    ['expiryDate', input.expiryDate],
    ['manufacturedDate', input.manufacturedDate],
  ] as const) {
    if (value !== null && !isIsoDate(value)) {
      return err(CommonErrors.ValidationFailed({ field, value }));
    }
  }
  if (
    input.expiryDate !== null &&
    input.manufacturedDate !== null &&
    input.manufacturedDate > input.expiryDate
  ) {
    return err(
      CommonErrors.ValidationFailed({ field: 'manufacturedDate', reason: 'after expiry' }),
    );
  }
  return ok({ ...input, batchNumber });
}

/**
 * Receiving into an existing batch number: dates fill in where the batch had none, and a different
 * expiry is refused (two lots under one number would make FEFO pick the wrong one).
 */
export function mergeBatch(existing: Batch, input: BatchInput): Result<Batch> {
  if (
    existing.expiryDate !== null &&
    input.expiryDate !== null &&
    existing.expiryDate !== input.expiryDate
  ) {
    return err(
      InventoryErrors.BatchMismatch({
        batchNumber: existing.batchNumber,
        expiryDate: existing.expiryDate,
      }),
    );
  }
  return ok({
    ...existing,
    expiryDate: existing.expiryDate ?? input.expiryDate,
    manufacturedDate: existing.manufacturedDate ?? input.manufacturedDate,
  });
}
