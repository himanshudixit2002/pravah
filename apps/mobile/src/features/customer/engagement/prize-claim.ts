import { type BadgeTone } from '@pravah/ui-native';
import { type PrizeClaimInput, type Winning, type WinnerStatus } from '../data/engagement';
import { validateAddress, type AddressDraft, type AddressErrors } from '../shared/address';

export const WINNER_STATUS_KEYS = {
  notified: 'customer.winnings.status.notified',
  verified: 'customer.winnings.status.verified',
  claimed: 'customer.winnings.status.claimed',
  fulfilling: 'customer.winnings.status.fulfilling',
  delivered: 'customer.winnings.status.delivered',
  forfeited: 'customer.winnings.status.forfeited',
} as const satisfies Record<WinnerStatus, string>;

export function winnerTone(status: WinnerStatus): BadgeTone {
  switch (status) {
    case 'notified':
      return 'info';
    case 'verified':
      return 'accent';
    case 'claimed':
    case 'fulfilling':
      return 'warning';
    case 'delivered':
      return 'success';
    case 'forfeited':
      return 'danger';
  }
}

/**
 * A prize can be claimed once the business verified the winner (engagement's winner machine:
 * notified → verified → claimed) and before the claim deadline.
 */
export function canClaimPrize(winning: Winning, nowMs: number): boolean {
  if (winning.status !== 'verified') return false;
  if (winning.claimDeadline === null) return true;
  const deadline = Date.parse(winning.claimDeadline);
  return Number.isNaN(deadline) || deadline > nowMs;
}

export type PrizeClaimChoice =
  | { readonly method: 'delivery'; readonly address: AddressDraft }
  | { readonly method: 'pickup'; readonly pickupSlotId: string | null };

/** The claim to send, or what is missing (address problems, no pickup slot chosen). */
export function toPrizeClaim(
  winnerId: string,
  choice: PrizeClaimChoice,
):
  | { readonly ok: true; readonly value: PrizeClaimInput }
  | { readonly ok: false; readonly errors: AddressErrors; readonly slotMissing: boolean } {
  if (choice.method === 'pickup') {
    return choice.pickupSlotId === null
      ? { ok: false, errors: {}, slotMissing: true }
      : { ok: true, value: { winnerId, method: 'pickup', pickupSlotId: choice.pickupSlotId } };
  }
  const address = validateAddress(choice.address);
  return address.ok
    ? {
        ok: true,
        value: { winnerId, method: 'delivery', address: { ...address.value, stateCode: null } },
      }
    : { ok: false, errors: address.errors, slotMissing: false };
}
