import type { TransferDto } from '@pravah/inventory';
import { compareQuantities } from '@/features/catalog/shared/quantity';

/**
 * A transfer's progress as stepper steps (created → in transit → received), which actions apply
 * in its state, and the receipt a partial "receive" form describes.
 */
export const TRANSFER_STEPS = ['created', 'inTransit', 'received'] as const;
export type TransferStep = (typeof TRANSFER_STEPS)[number];
export type StepState = 'complete' | 'current' | 'upcoming' | 'error';

type TransferState = Pick<TransferDto, 'status' | 'dispatchedAt'>;

export function stepStates(transfer: TransferState): Record<TransferStep, StepState> {
  switch (transfer.status) {
    case 'draft':
      return { created: 'current', inTransit: 'upcoming', received: 'upcoming' };
    case 'dispatched':
      return { created: 'complete', inTransit: 'current', received: 'upcoming' };
    case 'received':
      return { created: 'complete', inTransit: 'complete', received: 'complete' };
    case 'cancelled':
      // cancelled before dispatch fails the transit step; after dispatch, the receipt step
      return transfer.dispatchedAt === null
        ? { created: 'complete', inTransit: 'error', received: 'upcoming' }
        : { created: 'complete', inTransit: 'complete', received: 'error' };
  }
}

/** The step the stepper announces: the current one, else the failed one, else the last. */
export function activeStep(states: Readonly<Record<TransferStep, StepState>>): number {
  const current = TRANSFER_STEPS.findIndex((step) => states[step] === 'current');
  if (current !== -1) return current;
  const failed = TRANSFER_STEPS.findIndex((step) => states[step] === 'error');
  return failed !== -1 ? failed : TRANSFER_STEPS.length - 1;
}

export interface TransferActions {
  readonly dispatch: boolean;
  readonly receive: boolean;
  readonly cancel: boolean;
}

export function transferActions(transfer: TransferState, canTransfer: boolean): TransferActions {
  if (!canTransfer) return { dispatch: false, receive: false, cancel: false };
  return {
    dispatch: transfer.status === 'draft',
    receive: transfer.status === 'dispatched',
    cancel: transfer.status === 'draft' || transfer.status === 'dispatched',
  };
}

const QUANTITY = /^\d+(?:\.\d{1,3})?$/;

export type ReceiptCheck =
  | { readonly ok: true; readonly lines: { lineId: string; quantity: string }[] }
  | { readonly ok: false; readonly code: 'NOTHING_TO_RECEIVE' | 'INVALID_QUANTITY' | 'INVENTORY_TRANSFER_OVER_RECEIPT'; readonly lineId: string | null };

/**
 * The lines of a (possibly partial) receipt: each typed quantity is a decimal no larger than what
 * is still in transit on its line; blank or zero lines are left out; at least one line must move.
 */
export function receiptLines(
  transfer: Pick<TransferDto, 'lines'>,
  quantities: Readonly<Record<string, string>>,
): ReceiptCheck {
  const lines: { lineId: string; quantity: string }[] = [];
  for (const line of transfer.lines) {
    const typed = (quantities[line.id] ?? '').trim();
    if (typed === '') continue;
    if (!QUANTITY.test(typed)) return { ok: false, code: 'INVALID_QUANTITY', lineId: line.id };
    if (compareQuantities(typed, '0') === 0) continue;
    if (compareQuantities(typed, line.outstanding) > 0) {
      return { ok: false, code: 'INVENTORY_TRANSFER_OVER_RECEIPT', lineId: line.id };
    }
    lines.push({ lineId: line.id, quantity: typed });
  }
  if (lines.length === 0) return { ok: false, code: 'NOTHING_TO_RECEIVE', lineId: null };
  return { ok: true, lines };
}

/** Every line's outstanding quantity, the default of the receive form ("receive everything"). */
export function outstandingQuantities(transfer: Pick<TransferDto, 'lines'>): Record<string, string> {
  return Object.fromEntries(transfer.lines.map((line) => [line.id, line.outstanding]));
}
