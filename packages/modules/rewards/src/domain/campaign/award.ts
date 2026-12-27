import { type CustomerId, type Money, type OrganizationId } from '@pravah/kernel';
import { type EventPayload } from '@pravah/events';
import { type JsonObject } from '../json';
import { type RewardItem } from '../rules/types';
import {
  type CampaignId,
  type GrantSourceType,
  type RewardGrantId,
  type RewardType,
  type TraceId,
  type VoucherId,
} from '../types';

/** The voucher an award item mints (id, code and signature chosen before the write). */
export interface AwardVoucher {
  readonly id: VoucherId;
  readonly code: string;
  readonly value: Money | null;
  readonly giftId: string | null;
  readonly tierKey: string | null;
  readonly expiresAt: Date;
  readonly qrSignature: string | null;
}

/** One reward of an award; becomes one `reward_grants` row and one `RewardGranted` event. */
export interface AwardItem {
  readonly grantId: RewardGrantId;
  /** 0-based position in the award; position 0 carries the one-award-per-purchase unique index. */
  readonly position: number;
  readonly ruleId: string;
  readonly actionType: string;
  readonly rewardType: RewardType;
  readonly reward: RewardItem;
  readonly voucher: AwardVoucher | null;
  readonly instantWinPlayId: string | null;
}

/** The stored explanation: facts the rules saw and the campaign evaluation trace. */
export interface TraceRecord {
  readonly id: TraceId;
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly sourceType: GrantSourceType;
  readonly sourceId: string | null;
  readonly facts: JsonObject;
  readonly trace: JsonObject;
  readonly createdAt: Date;
}

/**
 * Everything one campaign grants for one purchase (or referral, or claim of an external invoice).
 * `awardKey` identifies the purchase across every route (the invoice fingerprint), so the same purchase
 * can never be rewarded twice by the same campaign, whether it arrives as `InvoiceIssued`, a QR claim,
 * an invoice-number claim or an uploaded copy.
 */
export interface Award {
  readonly organizationId: OrganizationId;
  readonly campaignId: CampaignId;
  readonly customerId: CustomerId;
  readonly awardKey: string;
  readonly sourceType: GrantSourceType;
  readonly sourceId: string | null;
  readonly sourceInvoiceId: string | null;
  readonly cost: Money;
  /** No purchase before this one (campaign analytics: new versus returning customers). */
  readonly newCustomer: boolean;
  readonly items: readonly AwardItem[];
  readonly trace: TraceRecord;
}

export type GrantOutcome =
  | { readonly status: 'granted'; readonly items: readonly AwardItem[] }
  | { readonly status: 'duplicate'; readonly grantIds: readonly RewardGrantId[] };

export function rewardTypeOf(reward: RewardItem): RewardType {
  switch (reward.kind) {
    case 'discount':
      return reward.rewardType;
    case 'free_delivery':
      return 'free_delivery';
    case 'voucher':
      return 'voucher';
    case 'draw_entries':
      return 'draw_entries';
    case 'points':
      return 'points';
    case 'points_multiplier':
      return 'points_multiplier';
    case 'instant_win_play':
      return 'instant_win_play';
    case 'tier_upgrade':
      return 'tier_upgrade';
  }
}

/** `RewardGranted` payload for one item, exactly as `rewards_grant` builds it in SQL. */
export function rewardGrantedPayload(award: Award, item: AwardItem): EventPayload<'RewardGranted'> {
  const r = item.reward;
  return {
    organizationId: award.organizationId,
    campaignId: award.campaignId,
    ruleId: item.ruleId,
    customerId: award.customerId,
    sourceType: award.sourceType,
    sourceId: award.sourceId,
    rewardType: item.rewardType,
    voucherId: item.voucher?.id ?? null,
    couponId: null,
    drawEntries: r.kind === 'draw_entries' ? r.entries : null,
    drawId: r.kind === 'draw_entries' ? r.drawId : null,
    points: r.kind === 'points' ? r.points : null,
    pointsMultiplierBasisPoints: r.kind === 'points_multiplier' ? String(r.basisPoints) : null,
    instantWinPlayId: item.instantWinPlayId,
    tierKey: r.kind === 'tier_upgrade' ? r.tierKey : r.kind === 'voucher' ? r.tierKey : null,
    traceId: award.trace.id,
  };
}

/** `VoucherIssued` payload for a voucher item. */
export function voucherIssuedPayload(award: Award, voucher: AwardVoucher): EventPayload<'VoucherIssued'> {
  return {
    organizationId: award.organizationId,
    voucherId: voucher.id,
    campaignId: award.campaignId,
    customerId: award.customerId,
    tierKey: voucher.tierKey,
    value: voucher.value === null ? null : voucher.value.toJSON(),
    giftId: voucher.giftId,
    expiresAt: voucher.expiresAt.toISOString(),
    sourceInvoiceId: award.sourceInvoiceId,
  };
}
