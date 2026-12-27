import { asId, ensureFeature, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { createCoupon } from '../../domain/coupon';
import { RewardsErrors } from '../../domain/errors';
import { type RuleSet } from '../../domain/rules/types';
import { checkRuleSet, stagesOf } from '../../domain/rules/validate';
import { PERMISSIONS } from '../../domain/types';
import { CreateCouponInputSchema, type CouponDto, type CreateCouponInput } from '../../contracts/codes';
import { metaOf, requireMember } from '../access';
import { loadCampaign } from '../campaigns/support';
import { type RewardsDeps } from '../deps';
import { toCouponDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Creates a discount coupon ("DIWALI10") for a campaign (feature `coupons`). The discount comes from the
 * coupon's own rules or the campaign's, which must contain a checkout action (percentage or flat
 * discount, free item, buy X get Y, free delivery). Codes are unique per organization across coupons
 * and vouchers.
 */
export class CreateCouponUseCase {
  constructor(private readonly deps: Pick<RewardsDeps, 'coupons' | 'campaigns' | 'entitlements' | 'registries' | 'ids'>) {}

  async execute(input: CreateCouponInput, ctx: ActorContext): AsyncResult<CouponDto> {
    const orgId = requireMember(ctx, PERMISSIONS.campaignManage);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(CreateCouponInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const feature = await ensureFeature(this.deps.entitlements, orgId.value, 'coupons');
    if (!feature.ok) return feature;
    const campaign = await loadCampaign(this.deps.campaigns, orgId.value, v.campaignId);
    if (!campaign.ok) return campaign;
    let discount: RuleSet | null = null;
    if (v.discount !== undefined && v.discount !== null) {
      const checked = checkRuleSet(v.discount, this.deps.registries);
      if (checked.ruleSet === null) return err(RewardsErrors.RulesInvalid({ issues: checked.issues }));
      discount = checked.ruleSet;
    }
    const rules = discount ?? campaign.value.rules;
    if (!stagesOf(rules, this.deps.registries).includes('checkout')) {
      return err(RewardsErrors.CodeInvalid({ reason: 'the coupon needs a checkout discount action' }));
    }
    const coupon = createCoupon({
      id: this.deps.ids.next<'CouponId'>(),
      organizationId: orgId.value,
      campaignId: campaign.value.id,
      code: normalizeCode(v.code),
      type: v.type,
      maxUses: v.maxUses,
      customerId: v.customerId === null ? null : asId(v.customerId),
      discount,
      expiresAt: v.expiresAt === null ? null : new Date(v.expiresAt),
      now: ctx.clock.now(),
      actorId: ctx.actorId,
    });
    if (!coupon.ok) return coupon;
    const saved = await this.deps.coupons.insert(coupon.value, metaOf(ctx));
    return saved.ok ? ok(toCouponDto(saved.value)) : saved;
  }
}
