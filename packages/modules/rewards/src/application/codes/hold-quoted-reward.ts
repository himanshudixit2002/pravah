import { asId, err, ok, type ActorContext, type AsyncResult, type CustomerId, type Money } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { RewardsErrors } from '../../domain/errors';
import { checkVoucherUse, couponUsabilityReasons, reasonError, type RedemptionReason } from '../../domain/redemption';
import { localDate } from '../../domain/time';
import { type AccountingTreatment, PERMISSIONS } from '../../domain/types';
import { type ReservationDto } from '../../contracts/codes';
import { metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toReservationDto } from '../dto';

const MINUTE_MS = 60_000;

export interface HoldQuotedRewardInput {
  readonly code: string;
  readonly invoiceId: string;
  readonly idempotencyKey: string;
  readonly customerId: string | null;
  readonly branchId: string | null;
  /** The amount `ValidateCode` quoted for this cart moments earlier (same server request). */
  readonly amount: Money;
  readonly treatment: AccountingTreatment;
}

/**
 * Holds a code at the amount a fresh `ValidateCode` quoted, for checkouts that hand over the quote but
 * not the cart again (sales' `RewardsRedemptionPort.applyRedemption`). Everything that does not depend
 * on the cart is re-checked (status, expiry, binding, holds, limits, budget; a voucher's amount never
 * above its value, and its treatment must be its campaign's), then the atomic reservation re-checks
 * under row locks. Server-side only: the quote never comes from a client.
 */
export class HoldQuotedRewardUseCase {
  constructor(
    private readonly deps: Pick<RewardsDeps, 'vouchers' | 'coupons' | 'campaigns' | 'redemptions' | 'ids' | 'config'>,
  ) {}

  async execute(input: HoldQuotedRewardInput, ctx: ActorContext): AsyncResult<ReservationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.voucherRedeem);
    if (!orgId.ok) return orgId;
    if (!input.amount.isPositive() || input.amount.currency.code !== this.deps.config.currency) {
      return err(RewardsErrors.CodeInvalid({ reason: 'the quoted amount is not valid' }));
    }
    const code = normalizeCode(input.code);
    const customerId: CustomerId | null = input.customerId === null ? null : asId(input.customerId);
    const now = ctx.clock.now();
    const voucher = await this.deps.vouchers.findByCode(orgId.value, code);
    if (!voucher.ok) return voucher;
    const coupon = voucher.value === null ? await this.deps.coupons.findByCode(orgId.value, code) : ok(null);
    if (!coupon.ok) return coupon;
    const target = voucher.value ?? coupon.value;
    if (target === null) return err(RewardsErrors.CodeNotFound({ code }));
    const campaign = await this.deps.campaigns.findById(orgId.value, target.campaignId);
    if (!campaign.ok) return campaign;
    if (campaign.value === null) return err(RewardsErrors.CampaignNotFound({ campaignId: target.campaignId }));
    const props = campaign.value.snapshot();
    const usage = await this.deps.redemptions.usage(
      orgId.value,
      { kind: voucher.value !== null ? 'voucher' : 'coupon', id: target.id, campaignId: props.id },
      customerId,
      input.invoiceId,
      localDate(now, props.schedule.timezone),
      now,
    );
    if (!usage.ok) return usage;
    let reasons: readonly RedemptionReason[];
    if (voucher.value !== null) {
      const verdict = checkVoucherUse({
        voucher: voucher.value,
        campaign: props,
        now,
        customerId,
        branchId: input.branchId,
        route: 'cart',
        heldByOther: usage.value.heldByOther,
        applied: [],
        billTotal: input.amount,
      });
      reasons = verdict.reasons;
      const value = voucher.value.value;
      if (value !== null && input.amount.greaterThan(value)) return err(RewardsErrors.CodeInvalid({ reason: 'above the voucher value' }));
      if (input.treatment !== props.accountingTreatment) return err(RewardsErrors.RedemptionRouteMismatch());
    } else if (coupon.value !== null) {
      reasons = couponUsabilityReasons({
        coupon: coupon.value,
        campaign: props,
        now,
        customerId,
        branchId: input.branchId,
        activeHolds: usage.value.activeHolds,
        customerUses: usage.value.customerUses,
        dayUses: usage.value.dayUses,
        applied: [],
      });
      if (input.treatment !== 'discount_allowed') return err(RewardsErrors.RedemptionRouteMismatch());
    } else {
      return err(RewardsErrors.CodeNotFound({ code }));
    }
    const first = reasons[0];
    if (first !== undefined) return err(reasonError(first, { code, reasons }));
    const held = await this.deps.redemptions.reserve(
      {
        reservationId: this.deps.ids.next<'ReservationId'>(),
        organizationId: orgId.value,
        kind: voucher.value !== null ? 'voucher' : 'coupon',
        voucherId: voucher.value?.id ?? null,
        couponId: coupon.value?.id ?? null,
        code,
        campaignId: props.id,
        customerId,
        invoiceId: input.invoiceId,
        idempotencyKey: input.idempotencyKey,
        branchId: input.branchId,
        discount: input.amount,
        treatment: input.treatment,
        expiresAt: new Date(now.getTime() + this.deps.config.holdMinutes * MINUTE_MS),
      },
      metaOf(ctx),
    );
    return held.ok ? ok(toReservationDto(held.value)) : held;
  }
}
