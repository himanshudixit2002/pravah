import { type WalletItem, type WalletKind } from '../data/rewards';

/** The wallet's tabs (SPEC: active, used, expired). Revoked items sit with the expired ones. */
export const WALLET_TABS = ['active', 'used', 'expired'] as const;
export type WalletTab = (typeof WALLET_TABS)[number];

export interface WalletFilter {
  readonly tab: WalletTab;
  /** Null for every business. */
  readonly organizationId: string | null;
  /** Null for vouchers and coupons. */
  readonly kind: WalletKind | null;
}

export const DEFAULT_WALLET_FILTER: WalletFilter = { tab: 'active', organizationId: null, kind: null };

/** Vouchers expiring within this window are flagged on cards and on Home. */
export const EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000;

function epoch(iso: string | null): number | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The tab an item belongs to now. An active item whose expiry passed while the list was cached
 * counts as expired at once, before the server's expiry job catches up.
 */
export function walletTabOf(item: WalletItem, nowMs: number): WalletTab {
  switch (item.state) {
    case 'redeemed':
      return 'used';
    case 'expired':
    case 'revoked':
      return 'expired';
    case 'active': {
      const expires = epoch(item.expiresAt);
      return expires !== null && expires <= nowMs ? 'expired' : 'active';
    }
  }
}

export function isExpiringSoon(item: WalletItem, nowMs: number): boolean {
  if (walletTabOf(item, nowMs) !== 'active') return false;
  const expires = epoch(item.expiresAt);
  return expires !== null && expires - nowMs <= EXPIRING_SOON_MS;
}

/** Active: soonest expiry first (no expiry last). Used: latest use first. Expired: latest first. */
function compareFor(tab: WalletTab): (a: WalletItem, b: WalletItem) => number {
  const latestFirst = (a: number | null, b: number | null) => (b ?? 0) - (a ?? 0);
  switch (tab) {
    case 'active':
      return (a, b) => {
        const ea = epoch(a.expiresAt) ?? Number.POSITIVE_INFINITY;
        const eb = epoch(b.expiresAt) ?? Number.POSITIVE_INFINITY;
        if (ea !== eb) return ea < eb ? -1 : 1;
        return latestFirst(epoch(a.issuedAt), epoch(b.issuedAt));
      };
    case 'used':
      return (a, b) => latestFirst(epoch(a.redeemedAt), epoch(b.redeemedAt));
    case 'expired':
      return (a, b) => latestFirst(epoch(a.expiresAt), epoch(b.expiresAt));
  }
}

/** The items a tab shows for the chosen business and kind, in display order. */
export function filterWallet(
  items: readonly WalletItem[],
  filter: WalletFilter,
  nowMs: number,
): WalletItem[] {
  return items
    .filter(
      (item) =>
        walletTabOf(item, nowMs) === filter.tab &&
        (filter.organizationId === null || item.organizationId === filter.organizationId) &&
        (filter.kind === null || item.kind === filter.kind),
    )
    .sort(compareFor(filter.tab));
}

/** Items per tab for the tab badges, after the business and kind filters. */
export function walletCounts(
  items: readonly WalletItem[],
  filter: Omit<WalletFilter, 'tab'>,
  nowMs: number,
): Record<WalletTab, number> {
  const counts: Record<WalletTab, number> = { active: 0, used: 0, expired: 0 };
  for (const item of items) {
    if (filter.organizationId !== null && item.organizationId !== filter.organizationId) continue;
    if (filter.kind !== null && item.kind !== filter.kind) continue;
    counts[walletTabOf(item, nowMs)] += 1;
  }
  return counts;
}

export interface WalletBusiness {
  readonly organizationId: string;
  readonly name: string;
  readonly count: number;
}

/** Businesses that issued something in the wallet, most items first, for the filter chips. */
export function walletBusinesses(items: readonly WalletItem[]): WalletBusiness[] {
  const byId = new Map<string, WalletBusiness>();
  for (const item of items) {
    const existing = byId.get(item.organizationId);
    byId.set(item.organizationId, {
      organizationId: item.organizationId,
      name: item.businessName,
      count: (existing?.count ?? 0) + 1,
    });
  }
  return [...byId.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
