import { Money, err, ok, type AsyncResult, type CustomerId, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { RewardsErrors } from '../../domain/errors';
import { pendingEvent } from '../../domain/pending-event';
import {
  type CodeUsage,
  type RedeemVoucherCommand,
  type RedemptionRepository,
  type RedemptionResult,
  type ReserveCommand,
  type WriteMeta,
} from '../../domain/ports';
import { checkVoucherUse, reasonError } from '../../domain/redemption';
import { isLiveHold, type ReservationProps } from '../../domain/reservation';
import { localDate } from '../../domain/time';
import { type CampaignId, type ReservationId } from '../../domain/types';
import { applyVoucherEvent, isOpen, isPastExpiry, voucherRedeemedEvent, type VoucherProps } from '../../domain/voucher';
import { type InMemoryRewardsStore } from './store';

const REDEEM_SCOPE = 'rewards.redeem';

/** In-memory mirror of `rewards_redeem`, `rewards_reserve`, `rewards_release` and `rewards_finalize_redemptions`. */
export class InMemoryRedemptionRepository implements RedemptionRepository {
  constructor(private readonly store: InMemoryRewardsStore) {}

  async redeemVoucher(command: RedeemVoucherCommand, meta: WriteMeta): AsyncResult<RedemptionResult> {
    const s = this.store;
    const key = `${command.organizationId}:${REDEEM_SCOPE}:${command.idempotencyKey}`;
    const previous = s.redemptionReplies.get(key);
    if (previous !== undefined) return ok({ ...previous, replayed: true });
    const voucher = s.vouchers.get(command.voucherId);
    if (voucher?.organizationId !== command.organizationId) return err(RewardsErrors.CodeNotFound());
    const campaign = s.campaigns.get(voucher.campaignId);
    if (!campaign) return err(RewardsErrors.CampaignNotFound({ campaignId: voucher.campaignId }));
    const verdict = checkVoucherUse({
      voucher,
      campaign,
      now: meta.at,
      customerId: command.customerId,
      branchId: command.branchId,
      route: 'after_billing',
      heldByOther: this.liveHoldOn('voucher', voucher.id, null, meta.at)?.id ?? null,
      applied: [],
      billTotal: null,
    });
    const first = verdict.reasons[0];
    if (first !== undefined) return err(reasonError(first, { voucherId: voucher.id }));
    if (command.invoiceId !== null && this.campaignVoucherOnInvoice(voucher.campaignId, command.invoiceId)) {
      return err(RewardsErrors.StackingNotAllowed({ reason: 'one voucher of a campaign per invoice' }));
    }
    const redeemed = this.redeemNow(voucher, command.invoiceId, command.branchId, command.customerId, meta);
    if (!redeemed.ok) return redeemed;
    const value = voucher.value ?? Money.zero(campaign.currency);
    const result: RedemptionResult = { voucher: redeemed.value, value, treatment: campaign.accountingTreatment, replayed: false };
    s.redemptionReplies.set(key, result);
    await s.emit([voucherRedeemedEvent(redeemed.value, campaign.accountingTreatment, value)], meta, voucher.organizationId);
    return ok(result);
  }

  reserve(command: ReserveCommand, meta: WriteMeta): AsyncResult<ReservationProps> {
    const s = this.store;
    const same = [...s.reservations.values()].find(
      (r) => r.organizationId === command.organizationId && r.idempotencyKey === command.idempotencyKey,
    );
    if (same) return Promise.resolve(same.code === command.code ? ok(same) : err(RewardsErrors.CodeReserved({ code: command.code })));
    const campaign = s.campaigns.get(command.campaignId);
    if (campaign?.organizationId !== command.organizationId) {
      return Promise.resolve(err(RewardsErrors.CampaignNotFound({ campaignId: command.campaignId })));
    }
    if (command.kind === 'voucher') {
      const voucher = command.voucherId === null ? undefined : s.vouchers.get(command.voucherId);
      if (voucher?.organizationId !== command.organizationId) return Promise.resolve(err(RewardsErrors.CodeNotFound()));
      if (!isOpen(voucher)) return Promise.resolve(err(voucher.status === 'redeemed' ? RewardsErrors.AlreadyRedeemed() : RewardsErrors.VoucherRevoked()));
      if (isPastExpiry(voucher, meta.at)) return Promise.resolve(err(RewardsErrors.Expired()));
      if (this.liveHoldOn('voucher', voucher.id, command.invoiceId, meta.at)) return Promise.resolve(err(RewardsErrors.CodeReserved()));
    } else {
      const coupon = command.couponId === null ? undefined : s.coupons.get(command.couponId);
      if (coupon?.organizationId !== command.organizationId) return Promise.resolve(err(RewardsErrors.CodeNotFound()));
      if (coupon.status !== 'active') return Promise.resolve(err(RewardsErrors.CampaignInactive({ coupon: coupon.status })));
      if (coupon.expiresAt !== null && coupon.expiresAt.getTime() <= meta.at.getTime()) return Promise.resolve(err(RewardsErrors.Expired()));
      const usage = this.usageNow(command.organizationId, 'coupon', coupon.id, campaign.id, command.customerId, command.invoiceId, localDate(meta.at, campaign.schedule.timezone), meta.at);
      if (coupon.maxUses !== null && coupon.usedCount + usage.activeHolds >= coupon.maxUses) {
        return Promise.resolve(err(RewardsErrors.UsageLimitReached({ code: coupon.code })));
      }
      if (campaign.perCustomerLimit !== null && command.customerId !== null && usage.customerUses >= campaign.perCustomerLimit) {
        return Promise.resolve(err(RewardsErrors.PerCustomerLimit({ campaignId: campaign.id })));
      }
      if (campaign.perDayLimit !== null && usage.dayUses >= campaign.perDayLimit) {
        return Promise.resolve(err(RewardsErrors.DailyLimitReached({ campaignId: campaign.id })));
      }
      const discount = command.discount ?? Money.zero(campaign.currency);
      if (campaign.budget !== null && campaign.spent.add(discount).greaterThan(campaign.budget)) {
        return Promise.resolve(err(RewardsErrors.CampaignBudgetExhausted({ campaignId: campaign.id })));
      }
    }
    const reservation: ReservationProps = {
      id: command.reservationId,
      organizationId: command.organizationId,
      kind: command.kind,
      voucherId: command.voucherId,
      couponId: command.couponId,
      code: command.code,
      campaignId: command.campaignId,
      customerId: command.customerId,
      invoiceId: command.invoiceId,
      idempotencyKey: command.idempotencyKey,
      branchId: command.branchId,
      discount: command.discount,
      treatment: command.treatment,
      status: 'held',
      expiresAt: command.expiresAt,
      createdAt: meta.at,
      consumedAt: null,
      releasedAt: null,
      createdBy: meta.actorId,
    };
    s.reservations.set(reservation.id, reservation);
    return Promise.resolve(ok(reservation));
  }

  release(organizationId: OrganizationId, reservationId: ReservationId, meta: WriteMeta): AsyncResult<ReservationProps> {
    const r = this.store.reservations.get(reservationId);
    if (r?.organizationId !== organizationId) return Promise.resolve(err(RewardsErrors.ReservationNotFound({ reservationId })));
    if (r.status !== 'held') return Promise.resolve(ok(r));
    const released: ReservationProps = { ...r, status: 'released', releasedAt: meta.at };
    this.store.reservations.set(r.id, released);
    return Promise.resolve(ok(released));
  }

  async finalize(organizationId: OrganizationId, invoiceId: string, meta: WriteMeta): AsyncResult<readonly ReservationProps[]> {
    const s = this.store;
    const holds = [...s.reservations.values()]
      .filter((r) => r.organizationId === organizationId && r.invoiceId === invoiceId && r.status === 'held')
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const consumed: ReservationProps[] = [];
    for (const hold of holds) {
      const campaign = s.campaigns.get(hold.campaignId);
      if (!campaign) continue;
      if (hold.kind === 'voucher' && hold.voucherId !== null) {
        const voucher = s.vouchers.get(hold.voucherId);
        if (!voucher || !isOpen(voucher)) {
          s.reservations.set(hold.id, { ...hold, status: 'expired' });
          continue;
        }
        const redeemed = this.redeemNow(voucher, invoiceId, hold.branchId, hold.customerId, meta);
        if (!redeemed.ok) return redeemed;
        const value = hold.discount ?? voucher.value ?? Money.zero(campaign.currency);
        await s.emit([voucherRedeemedEvent(redeemed.value, hold.treatment, value)], meta, organizationId);
      } else if (hold.couponId !== null) {
        const coupon = s.coupons.get(hold.couponId);
        if (!coupon || s.couponRedemptions.some((u) => u.couponId === coupon.id && u.invoiceId === invoiceId)) {
          s.reservations.set(hold.id, { ...hold, status: 'expired' });
          continue;
        }
        const discount = hold.discount ?? Money.zero(campaign.currency);
        const usedCount = coupon.usedCount + 1;
        s.coupons.set(coupon.id, {
          ...coupon,
          usedCount,
          status: coupon.maxUses !== null && usedCount >= coupon.maxUses ? 'exhausted' : coupon.status,
          version: coupon.version + 1,
          updatedAt: meta.at,
        });
        s.couponRedemptions.push({
          couponId: coupon.id,
          organizationId,
          campaignId: campaign.id,
          invoiceId,
          customerId: hold.customerId,
          branchId: hold.branchId,
          discount,
          reservationId: hold.id,
          at: meta.at,
        });
        this.countCouponAward(campaign.id, hold.customerId, discount, campaign.schedule.timezone, meta.at);
        await s.emit(
          [
            pendingEvent('CouponRedeemed', {
              organizationId,
              couponId: coupon.id,
              campaignId: campaign.id,
              customerId: hold.customerId,
              invoiceId,
              discount: discount.toJSON(),
              redeemedAt: meta.at.toISOString(),
            }),
          ],
          meta,
          organizationId,
        );
      }
      const done: ReservationProps = { ...hold, status: 'consumed', consumedAt: meta.at };
      s.reservations.set(hold.id, done);
      consumed.push(done);
    }
    return ok(consumed);
  }

  findReservation(organizationId: OrganizationId, id: ReservationId): AsyncResult<ReservationProps | null> {
    const r = this.store.reservations.get(id);
    return Promise.resolve(ok(r?.organizationId === organizationId ? r : null));
  }

  usage(
    organizationId: OrganizationId,
    target: { readonly kind: 'voucher' | 'coupon'; readonly id: string; readonly campaignId: CampaignId },
    customerId: CustomerId | null,
    invoiceId: string | null,
    day: string,
    now: Date,
  ): AsyncResult<CodeUsage> {
    return Promise.resolve(ok(this.usageNow(organizationId, target.kind, target.id, target.campaignId, customerId, invoiceId, day, now)));
  }

  private usageNow(
    organizationId: string,
    kind: 'voucher' | 'coupon',
    id: string,
    campaignId: string,
    customerId: string | null,
    invoiceId: string | null,
    day: string,
    now: Date,
  ): CodeUsage {
    const live = [...this.store.reservations.values()].filter(
      (r) => r.organizationId === organizationId && isLiveHold(r, now) && r.invoiceId !== invoiceId,
    );
    const onTarget = live.filter((r) => (kind === 'voucher' ? r.voucherId === id : r.couponId === id));
    const customerHolds = customerId === null ? 0 : live.filter((r) => r.campaignId === campaignId && r.customerId === customerId).length;
    return {
      heldByOther: kind === 'voucher' ? (onTarget[0]?.id ?? null) : null,
      activeHolds: onTarget.length,
      customerUses: (customerId === null ? 0 : (this.store.customerCounters.get(`${campaignId}:${customerId}`) ?? 0)) + customerHolds,
      dayUses: (this.store.dayCounters.get(`${campaignId}:${day}`) ?? 0) + live.filter((r) => r.campaignId === campaignId && r.kind === 'coupon').length,
    };
  }

  private liveHoldOn(kind: 'voucher' | 'coupon', id: string, invoiceId: string | null, now: Date): ReservationProps | undefined {
    return [...this.store.reservations.values()].find(
      (r) => isLiveHold(r, now) && r.invoiceId !== invoiceId && (kind === 'voucher' ? r.voucherId === id : r.couponId === id),
    );
  }

  private campaignVoucherOnInvoice(campaignId: string, invoiceId: string): boolean {
    return [...this.store.vouchers.values()].some((v) => v.campaignId === campaignId && v.redeemedInvoiceId === invoiceId);
  }

  /** Marks a voucher redeemed (audited); bulk vouchers count their cost now (awards counted at issue). */
  private redeemNow(
    voucher: VoucherProps,
    invoiceId: string | null,
    branchId: string | null,
    customerId: CustomerId | null,
    meta: WriteMeta,
  ): Result<VoucherProps, DomainError> {
    const changed = applyVoucherEvent(
      voucher,
      'redeem',
      meta.at,
      meta.actorId,
      { redeemedInvoiceId: invoiceId, redeemedBranchId: branchId, customerId: voucher.customerId ?? customerId },
      invoiceId === null ? 'redeemed' : `invoice:${invoiceId}`,
    );
    if (!changed.ok) return changed;
    this.store.vouchers.set(voucher.id, changed.value.voucher);
    this.store.voucherTransitions.push(changed.value.transition);
    if (voucher.grantId === null && voucher.value !== null) {
      const campaign = this.store.campaigns.get(voucher.campaignId);
      if (campaign) this.store.campaigns.set(campaign.id, { ...campaign, spent: campaign.spent.add(voucher.value), updatedAt: meta.at });
    }
    return ok(changed.value.voucher);
  }

  /** A coupon use is the campaign's award: it counts against budget, cap, per-customer and per-day limits. */
  private countCouponAward(campaignId: string, customerId: string | null, discount: Money, timezone: string, at: Date): void {
    const s = this.store;
    const campaign = s.campaigns.get(campaignId);
    if (!campaign) return;
    s.campaigns.set(campaignId, {
      ...campaign,
      spent: campaign.spent.add(discount),
      issuedCount: campaign.issuedCount + 1,
      version: campaign.version + 1,
      updatedAt: at,
    });
    if (customerId !== null) {
      const key = `${campaignId}:${customerId}`;
      s.customerCounters.set(key, (s.customerCounters.get(key) ?? 0) + 1);
    }
    const dayKey = `${campaignId}:${localDate(at, timezone)}`;
    s.dayCounters.set(dayKey, (s.dayCounters.get(dayKey) ?? 0) + 1);
  }
}
