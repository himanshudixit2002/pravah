import { Money, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { planClawback } from '../../domain/clawback';
import { isJsonObject } from '../../domain/json';
import { pendingEvent, type PendingEvent } from '../../domain/pending-event';
import { type ClawbackOutcome, type ClawbackRepository, type GrantRecord, type WriteMeta } from '../../domain/ports';
import { applyVoucherEvent, voucherRevokedEvent } from '../../domain/voucher';
import { type InMemoryRewardsStore } from './store';

function pointsOf(grant: GrantRecord): number | null {
  const reward = grant.payload.reward;
  return isJsonObject(reward) && typeof reward.points === 'number' ? reward.points : null;
}

/** In-memory mirror of `rewards_revoke_for_source`: idempotent per grant (`revokedAt`). */
export class InMemoryClawbackRepository implements ClawbackRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  async revokeForSource(
    organizationId: OrganizationId,
    sourceInvoiceId: string,
    reason: 'invoice_voided' | 'refund',
    meta: WriteMeta,
  ): AsyncResult<ClawbackOutcome> {
    const s = this.store;
    const grants = s.grants.filter(
      (g) => g.organizationId === organizationId && g.sourceInvoiceId === sourceInvoiceId && g.revokedAt === null,
    );
    const actions = planClawback(
      grants.map((g) => ({
        grantId: g.id,
        campaignId: g.campaignId,
        rewardType: g.rewardType,
        voucherStatus: g.voucherId === null ? null : (s.vouchers.get(g.voucherId)?.status ?? null),
        policy: s.campaigns.get(g.campaignId)?.onRefund ?? 'ignore',
      })),
    );
    const events: (PendingEvent | null)[] = [];
    const flagged: { grantId: string; campaignId: string; customerId: string }[] = [];
    let revokedVouchers = 0;
    let revokedRewards = 0;
    const released = new Map<string, Money>();
    for (const action of actions) {
      const grant = grants.find((g) => g.id === action.grantId);
      if (!grant) continue;
      if (action.kind === 'revoke_voucher' && grant.voucherId !== null) {
        const voucher = s.vouchers.get(grant.voucherId);
        if (!voucher) continue;
        const changed = applyVoucherEvent(voucher, 'revoke', meta.at, meta.actorId, { revokeReason: reason }, reason);
        if (!changed.ok) return changed;
        s.vouchers.set(voucher.id, changed.value.voucher);
        s.voucherTransitions.push(changed.value.transition);
        events.push(voucherRevokedEvent(changed.value.voucher, reason));
        revokedVouchers += 1;
        const cost = voucher.value ?? Money.zero('INR');
        released.set(grant.campaignId, (released.get(grant.campaignId) ?? Money.zero(cost.currency)).add(cost));
      } else if (action.kind === 'revoke_reward') {
        revokedRewards += 1;
        events.push(
          pendingEvent('RewardRevoked', {
            organizationId,
            campaignId: grant.campaignId,
            customerId: grant.customerId,
            grantId: grant.id,
            rewardType: grant.rewardType,
            points: pointsOf(grant),
            sourceInvoiceId,
            reason,
            revokedAt: meta.at.toISOString(),
          }),
        );
      } else if (action.kind === 'flag') {
        flagged.push({ grantId: grant.id, campaignId: grant.campaignId, customerId: grant.customerId });
      }
    }
    // Every award from the invoice is void: release its counters once (position 0 marks the award).
    for (const award of grants.filter((g) => g.position === 0)) {
      const campaign = s.campaigns.get(award.campaignId);
      if (!campaign) continue;
      const spent = campaign.spent.subtract(released.get(award.campaignId) ?? Money.zero(campaign.currency));
      s.campaigns.set(campaign.id, {
        ...campaign,
        spent: spent.isNegative() ? Money.zero(campaign.currency) : spent,
        issuedCount: Math.max(0, campaign.issuedCount - 1),
        version: campaign.version + 1,
        updatedAt: meta.at,
      });
      released.delete(award.campaignId);
      const key = `${award.campaignId}:${award.customerId}`;
      s.customerCounters.set(key, Math.max(0, (s.customerCounters.get(key) ?? 0) - 1));
    }
    for (const g of grants) {
      const index = s.grants.indexOf(g);
      if (index >= 0) s.grants[index] = { ...g, revokedAt: meta.at };
    }
    await s.emit(events, meta, organizationId);
    return ok({ revokedVouchers, revokedRewards, flagged });
  }
}
