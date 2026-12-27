import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { RewardsErrors } from '../../domain/errors';
import { reasonError } from '../../domain/redemption';
import { PERMISSIONS } from '../../domain/types';
import { ApplyRewardInputSchema, type ApplyRewardInput, type ReservationDto } from '../../contracts/codes';
import { metaOf, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toReservationDto } from '../dto';
import { parseInput } from '../validate';
import { cartFacts, inspectCode, type LookupDeps } from './code-lookup';

const MINUTE_MS = 60_000;

/**
 * `ApplyCouponToCart` (coupons and vouchers): validates the code against the cart and holds it for the
 * invoice the checkout is building, so no other counter can spend it; sales stores the hold on the
 * invoice (`applied_rewards`) and `InvoiceIssued` consumes it. The same idempotency key returns the same
 * hold. The amount is a discount (`discount_allowed`) or a tender (`promotional_expense`).
 */
export class ApplyRewardToCartUseCase {
  constructor(private readonly deps: LookupDeps & Pick<RewardsDeps, 'ids'>) {}

  async execute(input: ApplyRewardInput, ctx: ActorContext): AsyncResult<ReservationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.voucherRedeem);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ApplyRewardInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const now = ctx.clock.now();
    const cart = cartFacts(v.cart, this.deps.config.currency, now);
    if (!cart.ok) return cart;
    const code = normalizeCode(v.code);
    const customerId = v.cart.customerId ? asId<'CustomerId'>(v.cart.customerId) : null;
    const inspection = await inspectCode(this.deps, {
      organizationId: orgId.value,
      code,
      route: 'cart',
      cart: cart.value,
      customerId,
      branchId: v.cart.branchId ?? null,
      appliedCampaignIds: v.cart.appliedCampaignIds,
      invoiceId: v.invoiceId,
      now,
    });
    if (!inspection.ok) return inspection;
    const found = inspection.value;
    if (found === null) return err(RewardsErrors.CodeNotFound({ code }));
    const first = found.verdict.reasons[0];
    if (first !== undefined) return err(reasonError(first, { code, reasons: found.verdict.reasons }));
    const held = await this.deps.redemptions.reserve(
      {
        reservationId: this.deps.ids.next<'ReservationId'>(),
        organizationId: orgId.value,
        kind: found.kind,
        voucherId: found.kind === 'voucher' ? found.voucher.id : null,
        couponId: found.kind === 'coupon' ? found.coupon.id : null,
        code,
        campaignId: found.campaign.id,
        customerId,
        invoiceId: v.invoiceId,
        idempotencyKey: v.idempotencyKey,
        branchId: v.cart.branchId ?? null,
        discount: found.verdict.discount,
        treatment: found.verdict.treatment,
        expiresAt: new Date(now.getTime() + this.deps.config.holdMinutes * MINUTE_MS),
      },
      metaOf(ctx),
    );
    return held.ok ? ok(toReservationDto(held.value)) : held;
  }
}
