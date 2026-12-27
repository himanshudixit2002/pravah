import { asId, err, normalizePageRequest, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { changeCouponStatus } from '../../domain/coupon';
import { RewardsErrors } from '../../domain/errors';
import { PERMISSIONS } from '../../domain/types';
import {
  ListCouponsInputSchema,
  SetCouponStatusInputSchema,
  type CouponDto,
  type ListCouponsInput,
  type SetCouponStatusInput,
} from '../../contracts/codes';
import { checkVersion, metaOf, requireAnyPermission, requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { toCouponDto } from '../dto';
import { parseInput } from '../validate';

/** Pauses, resumes or archives a coupon (exhausted and expired are set by the system). */
export class SetCouponStatusUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'coupons'>) {}

  async execute(input: SetCouponStatusInput, ctx: ActorContext): AsyncResult<CouponDto> {
    const orgId = requireMember(ctx, PERMISSIONS.campaignManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(SetCouponStatusInputSchema, input);
    if (!parsed.ok) return parsed;
    const found = await this.deps.coupons.findById(orgId.value, asId(parsed.value.couponId));
    if (!found.ok) return found;
    if (found.value === null) return err(RewardsErrors.CouponNotFound({ couponId: parsed.value.couponId }));
    const version = checkVersion(found.value.version, parsed.value.expectedVersion, 'coupon');
    if (!version.ok) return version;
    const changed = changeCouponStatus(found.value, parsed.value.status, ctx.clock.now());
    if (!changed.ok) return changed;
    const saved = await this.deps.coupons.setStatus(changed.value, parsed.value.expectedVersion, metaOf(ctx));
    return saved.ok ? ok(toCouponDto(saved.value)) : saved;
  }
}

export class ListCouponsQuery {
  constructor(private readonly deps: Pick<RewardsDeps, 'coupons'>) {}

  async execute(input: ListCouponsInput, ctx: ActorContext): AsyncResult<{ items: CouponDto[]; nextCursor: string | null }> {
    const orgId = requireAnyPermission(ctx, [PERMISSIONS.campaignView, PERMISSIONS.voucherRedeem]);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ListCouponsInputSchema, input);
    if (!parsed.ok) return parsed;
    const page = await this.deps.coupons.list(
      orgId.value,
      { campaignId: parsed.value.campaignId ? asId(parsed.value.campaignId) : undefined, status: parsed.value.status },
      normalizePageRequest(parsed.value),
    );
    if (!page.ok) return page;
    return ok({ items: page.value.items.map(toCouponDto), nextCursor: page.value.nextCursor });
  }
}
