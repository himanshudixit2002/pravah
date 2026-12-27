import { err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { pendingEvent } from '../../domain/pending-event';
import {
  rewardGrantedPayload,
  voucherIssuedPayload,
  type Award,
  type AwardItem,
  type GrantOutcome,
  type TraceRecord,
} from '../../domain/campaign/award';
import { checkCaps } from '../../domain/campaign/caps';
import { RewardsErrors } from '../../domain/errors';
import { toJsonObject } from '../../domain/json';
import { type AwardRepository, type GrantRecord, type RuleEvaluationLog, type WriteMeta } from '../../domain/ports';
import { localDate } from '../../domain/time';
import { type RewardGrantId, type TraceId } from '../../domain/types';
import { type VoucherProps } from '../../domain/voucher';
import { type InMemoryRewardsStore } from './store';

const MAX_CODE_ATTEMPTS = 5;

/** The prefix and random-part length of a code, so a collision is regenerated in the same shape. */
function specOf(code: string): { prefix: string | null; length: number } {
  const dash = code.lastIndexOf('-');
  return dash < 0 ? { prefix: null, length: code.length } : { prefix: code.slice(0, dash), length: code.length - dash - 1 };
}

/** The in-memory mirror of `rewards_grant` (see the migration): same checks, same order, same events. */
export class InMemoryAwardRepository implements AwardRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  async grant(award: Award, meta: WriteMeta): AsyncResult<GrantOutcome> {
    const s = this.store;
    const campaign = s.campaigns.get(award.campaignId);
    if (campaign?.organizationId !== award.organizationId) {
      return err(RewardsErrors.CampaignNotFound({ campaignId: award.campaignId }));
    }
    if (campaign.status !== 'active') return err(RewardsErrors.CampaignInactive({ status: campaign.status }));
    const existing = s.grants.filter((g) => g.campaignId === award.campaignId && g.awardKey === award.awardKey);
    if (existing.length > 0) return ok({ status: 'duplicate', grantIds: existing.map((g) => g.id) });
    const day = localDate(meta.at, campaign.schedule.timezone);
    const customerKey = `${campaign.id}:${award.customerId}`;
    const dayKey = `${campaign.id}:${day}`;
    const breach = checkCaps(
      campaign,
      {
        spent: campaign.spent,
        issuedCount: campaign.issuedCount,
        customerIssued: s.customerCounters.get(customerKey) ?? 0,
        dayIssued: s.dayCounters.get(dayKey) ?? 0,
      },
      award.cost,
    );
    if (breach !== null) return err(breach);
    // Phase 1: settle every code (regenerating collisions) before writing anything, so a failure
    // leaves no trace, exactly like the SQL function's transaction.
    const items: AwardItem[] = [];
    const usedHere = new Set<string>();
    for (const item of award.items) {
      if (item.voucher === null) {
        items.push(item);
        continue;
      }
      let code = item.voucher.code;
      for (let attempt = 0; s.codeTaken(award.organizationId, code) || usedHere.has(code); attempt += 1) {
        if (attempt >= MAX_CODE_ATTEMPTS) return err(RewardsErrors.CodeTaken({ code }));
        code = s.codes.generate(specOf(item.voucher.code));
      }
      usedHere.add(code);
      items.push({ ...item, voucher: { ...item.voucher, code } });
    }
    // Phase 2: write.
    for (const item of items) {
      if (item.voucher === null) continue;
      const voucher: VoucherProps = {
        id: item.voucher.id,
        organizationId: award.organizationId,
        campaignId: award.campaignId,
        code: item.voucher.code,
        codeType: 'customer_bound',
        status: 'issued',
        customerId: award.customerId,
        value: item.voucher.value,
        giftId: item.voucher.giftId,
        tierKey: item.voucher.tierKey,
        issuedAt: meta.at,
        claimedAt: null,
        redeemedAt: null,
        expiresAt: item.voucher.expiresAt,
        revokedAt: null,
        revokeReason: null,
        sourceType: award.sourceType,
        sourceId: award.sourceId,
        sourceInvoiceId: award.sourceInvoiceId,
        redeemedInvoiceId: null,
        redeemedBranchId: null,
        qrSignature: item.voucher.qrSignature,
        grantId: item.grantId,
        jobId: null,
        expiryRemindedAt: null,
        version: 1,
        createdAt: meta.at,
        updatedAt: meta.at,
      };
      s.vouchers.set(voucher.id, voucher);
      s.voucherTransitions.push({
        voucherId: voucher.id,
        organizationId: voucher.organizationId,
        from: null,
        to: 'issued',
        at: meta.at,
        by: meta.actorId,
        reason: `${award.sourceType}:${award.sourceId ?? ''}`,
      });
    }
    s.traces.set(award.trace.id, award.trace);
    for (const item of items) s.grants.push(this.grantRecord(award, item, meta.at));
    s.campaigns.set(campaign.id, {
      ...campaign,
      spent: campaign.spent.add(award.cost),
      issuedCount: campaign.issuedCount + 1,
      version: campaign.version + 1,
      updatedAt: meta.at,
    });
    s.customerCounters.set(customerKey, (s.customerCounters.get(customerKey) ?? 0) + 1);
    s.dayCounters.set(dayKey, (s.dayCounters.get(dayKey) ?? 0) + 1);
    const granted: Award = { ...award, items };
    await s.emit(
      items.flatMap((item) => [
        pendingEvent('RewardGranted', rewardGrantedPayload(granted, item)),
        item.voucher === null ? null : pendingEvent('VoucherIssued', voucherIssuedPayload(granted, item.voucher)),
      ]),
      meta,
      award.organizationId,
    );
    return ok({ status: 'granted', items });
  }

  findGrant(organizationId: OrganizationId | null, grantId: RewardGrantId): AsyncResult<GrantRecord | null> {
    const grant = this.store.grants.find((g) => g.id === grantId && (organizationId === null || g.organizationId === organizationId));
    return Promise.resolve(ok(grant ?? null));
  }

  private grantRecord(award: Award, item: AwardItem, at: Date): GrantRecord {
    return {
      id: item.grantId,
      organizationId: award.organizationId,
      campaignId: award.campaignId,
      customerId: award.customerId,
      ruleId: item.ruleId,
      rewardType: item.rewardType,
      position: item.position,
      awardKey: award.awardKey,
      sourceType: award.sourceType,
      sourceId: award.sourceId,
      sourceInvoiceId: award.sourceInvoiceId,
      voucherId: item.voucher?.id ?? null,
      payload: toJsonObject({ actionType: item.actionType, reward: item.reward, instantWinPlayId: item.instantWinPlayId }),
      traceId: award.trace.id,
      newCustomer: award.newCustomer,
      revokedAt: null,
      createdAt: at,
    };
  }
}

export class InMemoryRuleEvaluationLog implements RuleEvaluationLog {
  constructor(private readonly store: InMemoryRewardsStore) {}

  record(trace: TraceRecord): AsyncResult<void> {
    this.store.traces.set(trace.id, trace);
    return Promise.resolve(ok());
  }

  find(organizationId: OrganizationId | null, traceId: TraceId): AsyncResult<TraceRecord | null> {
    const trace = this.store.traces.get(traceId);
    return Promise.resolve(ok(trace && (organizationId === null || trace.organizationId === organizationId) ? trace : null));
  }
}
