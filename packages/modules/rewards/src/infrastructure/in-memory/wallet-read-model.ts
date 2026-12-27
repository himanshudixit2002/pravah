import { ok, type AsyncResult, type UserId } from '@pravah/kernel';
import { remainingUses } from '../../domain/coupon';
import { type WalletReadModel } from '../../domain/ports';
import { type VoucherId } from '../../domain/types';
import { type VoucherProps } from '../../domain/voucher';
import { type WalletEntry } from '../../domain/wallet';
import { type InMemoryRewardsStore } from './store';

/** The customer's wallet from the in-memory rows (`rewards_my_wallet` in SQL). */
export class InMemoryWalletReadModel implements WalletReadModel {
  constructor(private readonly store: InMemoryRewardsStore) {}

  listForUser(userId: UserId): AsyncResult<readonly WalletEntry[]> {
    const s = this.store;
    const mine = this.customersOf(userId);
    const entries: WalletEntry[] = [];
    for (const v of s.vouchers.values()) {
      if (v.customerId === null || !mine.has(v.customerId) || v.status === 'generated') continue;
      const campaign = s.campaigns.get(v.campaignId);
      const business = s.businesses.get(v.organizationId);
      entries.push({
        kind: 'voucher',
        id: v.id,
        organizationId: v.organizationId,
        organizationName: business?.name ?? '',
        organizationSlug: business?.slug ?? null,
        campaignId: v.campaignId,
        campaignName: campaign?.name ?? '',
        code: v.code,
        status: v.status,
        value: v.value,
        giftId: v.giftId,
        tierKey: v.tierKey,
        issuedAt: v.issuedAt ?? v.claimedAt,
        redeemedAt: v.redeemedAt,
        expiresAt: v.expiresAt,
        usesLeft: null,
      });
    }
    for (const c of s.coupons.values()) {
      if (c.customerId === null || !mine.has(c.customerId)) continue;
      const campaign = s.campaigns.get(c.campaignId);
      const business = s.businesses.get(c.organizationId);
      entries.push({
        kind: 'coupon',
        id: c.id,
        organizationId: c.organizationId,
        organizationName: business?.name ?? '',
        organizationSlug: business?.slug ?? null,
        campaignId: c.campaignId,
        campaignName: campaign?.name ?? '',
        code: c.code,
        status: c.status,
        value: null,
        giftId: null,
        tierKey: null,
        issuedAt: c.createdAt,
        redeemedAt: null,
        expiresAt: c.expiresAt,
        usesLeft: remainingUses(c, 0),
      });
    }
    return Promise.resolve(ok(entries));
  }

  findVoucherForUser(userId: UserId, voucherId: VoucherId): AsyncResult<VoucherProps | null> {
    const v = this.store.vouchers.get(voucherId);
    if (v === undefined || v.customerId === null) return Promise.resolve(ok(null));
    return Promise.resolve(ok(this.customersOf(userId).has(v.customerId) ? v : null));
  }

  private customersOf(userId: string): Set<string> {
    return new Set([...this.store.customerUsers.entries()].filter(([, user]) => user === userId).map(([customer]) => customer));
  }
}
