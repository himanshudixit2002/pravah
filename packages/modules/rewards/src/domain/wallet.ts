import { type Money } from '@pravah/kernel';
import { type CouponStatus, type VoucherStatus } from './types';

/** How the wallet shows an item. */
export const WALLET_STATES = ['active', 'used', 'expired', 'revoked'] as const;
export type WalletState = (typeof WALLET_STATES)[number];

/** One coupon or voucher of a customer, with the business it belongs to. */
export interface WalletEntry {
  readonly kind: 'voucher' | 'coupon';
  readonly id: string;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly organizationSlug: string | null;
  readonly campaignId: string;
  readonly campaignName: string;
  readonly code: string;
  readonly status: VoucherStatus | CouponStatus;
  readonly value: Money | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly issuedAt: Date | null;
  readonly redeemedAt: Date | null;
  readonly expiresAt: Date | null;
  /** Coupons: uses left (null = unlimited); vouchers: null. */
  readonly usesLeft: number | null;
}

export function walletState(entry: WalletEntry, now: Date): WalletState {
  if (entry.status === 'revoked' || entry.status === 'archived' || entry.status === 'paused') return 'revoked';
  if (entry.status === 'redeemed' || entry.status === 'exhausted' || entry.usesLeft === 0) return 'used';
  if (entry.status === 'expired' || (entry.expiresAt !== null && entry.expiresAt.getTime() <= now.getTime())) {
    return 'expired';
  }
  return 'active';
}

export interface WalletGroups {
  readonly active: readonly WalletEntry[];
  readonly used: readonly WalletEntry[];
  readonly expired: readonly WalletEntry[];
  readonly revoked: readonly WalletEntry[];
}

const byExpirySoonest = (a: WalletEntry, b: WalletEntry): number => {
  const ea = a.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const eb = b.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return ea !== eb ? ea - eb : a.id < b.id ? -1 : 1;
};

const byLatest = (a: WalletEntry, b: WalletEntry): number => {
  const ta = (a.redeemedAt ?? a.expiresAt ?? a.issuedAt)?.getTime() ?? 0;
  const tb = (b.redeemedAt ?? b.expiresAt ?? b.issuedAt)?.getTime() ?? 0;
  return ta !== tb ? tb - ta : a.id < b.id ? -1 : 1;
};

/** Groups the wallet: active ones expiring soonest first (countdowns), history newest first. */
export function assembleWallet(entries: readonly WalletEntry[], now: Date): WalletGroups {
  const groups: Record<WalletState, WalletEntry[]> = { active: [], used: [], expired: [], revoked: [] };
  for (const entry of entries) groups[walletState(entry, now)].push(entry);
  return {
    active: groups.active.sort(byExpirySoonest),
    used: groups.used.sort(byLatest),
    expired: groups.expired.sort(byLatest),
    revoked: groups.revoked.sort(byLatest),
  };
}
