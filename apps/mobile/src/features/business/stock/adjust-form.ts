import { Quantity, type UnitCode } from '@pravah/kernel';

/** Add stock found or returned, remove damaged or lost stock, or set the counted quantity. */
export type AdjustMode = 'add' | 'remove' | 'count';

/** Reasons a shelf adjustment usually has; `other` asks for the cashier's own words. */
export const ADJUST_REASONS = ['damaged', 'expired', 'lost', 'found', 'recount', 'other'] as const;
export type AdjustReason = (typeof ADJUST_REASONS)[number];

export interface AdjustFormValues {
  readonly mode: AdjustMode;
  readonly quantity: string;
  readonly reason: AdjustReason | null;
  readonly otherReason: string;
}

export type AdjustProblem = 'quantityInvalid' | 'reasonRequired' | 'reasonTooLong';

/** What inventory's `AdjustStock` line takes: a signed delta or the counted quantity. */
export interface AdjustSubmission {
  readonly kind: 'adjustment' | 'damage';
  readonly delta: string | null;
  readonly counted: string | null;
  readonly reason: string;
}

export type AdjustCheck =
  | { readonly ok: true; readonly submission: AdjustSubmission }
  | { readonly ok: false; readonly problems: readonly AdjustProblem[] };

/** Inventory's `maxReasonLength`. */
export const MAX_REASON_LENGTH = 500;

const QUANTITY = /^\d+(?:\.\d{1,3})?$/;

/**
 * Checks the form and builds the adjustment. A count may be zero (the shelf is empty); adding or
 * removing needs more than zero. Removing for damage or expiry is recorded as `damage`, so the
 * write-off shows separately in the stock ledger. `reasonLabel` turns a preset into the words
 * stored with the movement.
 */
export function checkAdjustForm(
  values: AdjustFormValues,
  unit: UnitCode,
  reasonLabel: (reason: Exclude<AdjustReason, 'other'>) => string,
): AdjustCheck {
  const problems: AdjustProblem[] = [];
  const text = values.quantity.trim();
  const quantity = QUANTITY.test(text) ? Quantity.of(text, unit) : null;
  const positive = quantity !== null && quantity.scaled > 0n;
  if (quantity === null || (values.mode !== 'count' && !positive)) problems.push('quantityInvalid');
  const reason =
    values.reason === null
      ? ''
      : values.reason === 'other'
        ? values.otherReason.trim()
        : reasonLabel(values.reason);
  if (reason === '') problems.push('reasonRequired');
  if (reason.length > MAX_REASON_LENGTH) problems.push('reasonTooLong');
  if (problems.length > 0 || quantity === null) return { ok: false, problems };
  const amount = quantity.toDecimalString();
  const writeOff =
    values.mode === 'remove' && (values.reason === 'damaged' || values.reason === 'expired');
  return {
    ok: true,
    submission: {
      kind: writeOff ? 'damage' : 'adjustment',
      delta: values.mode === 'add' ? amount : values.mode === 'remove' ? `-${amount}` : null,
      counted: values.mode === 'count' ? amount : null,
      reason,
    },
  };
}

/**
 * The on-hand quantity after the adjustment, for the preview ("12 → 10 pcs"); null while the
 * quantity is not a valid number.
 */
export function previewOnHand(
  currentOnHand: string,
  mode: AdjustMode,
  quantity: string,
  unit: UnitCode,
): string | null {
  const text = quantity.trim();
  if (!QUANTITY.test(text) || !/^-?\d+(?:\.\d{1,3})?$/.test(currentOnHand)) return null;
  const current = Quantity.of(currentOnHand, unit);
  const change = Quantity.of(text, unit);
  const next =
    mode === 'add' ? current.add(change) : mode === 'remove' ? current.subtract(change) : change;
  return next.toDecimalString();
}
