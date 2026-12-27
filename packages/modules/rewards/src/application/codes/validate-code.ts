import { asId, err, ok, type ActorContext, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { normalizeCode } from '../../domain/codes';
import { RewardsErrors } from '../../domain/errors';
import { type VelocityScope, PERMISSIONS } from '../../domain/types';
import { ValidateCodeInputSchema, type CodeValidationDto, type ValidateCodeInput } from '../../contracts/codes';
import { requireMember } from '../access';
import { type RewardsDeps } from '../deps';
import { moneyOrNull } from '../dto';
import { parseInput } from '../validate';
import { cartFacts, inspectCode, type LookupDeps } from './code-lookup';

/** Rate limit on code checks per device and IP (SPEC: rate limiting on code validation). */
async function withinRate(
  deps: Pick<RewardsDeps, 'velocity' | 'config'>,
  hints: { deviceId?: string | undefined; ip?: string | undefined },
  now: Date,
): AsyncResult<boolean> {
  const keys: [VelocityScope, string][] = [];
  if (hints.deviceId) keys.push(['device', `validate:${hints.deviceId}`]);
  if (hints.ip) keys.push(['ip', `validate:${hints.ip.toLowerCase()}`]);
  for (const [scope, key] of keys) {
    const hit = await deps.velocity.hit(scope, key, now);
    if (!hit.ok) return hit;
    const hour = await deps.velocity.count(scope, key, now, 1);
    if (!hour.ok) return hour;
    if (hour.value > deps.config.validationsPerHour) return ok(false);
  }
  return ok(true);
}

/**
 * Checks a coupon or voucher at the POS or checkout without changing anything: whether it can be used
 * on this cart (or after billing), why not (`CODE_NOT_FOUND`, `EXPIRED`, `ALREADY_REDEEMED`,
 * `NOT_FOR_CUSTOMER`, `CAMPAIGN_INACTIVE`, `MIN_SPEND_NOT_MET`, `BRANCH_NOT_ELIGIBLE`,
 * `STACKING_NOT_ALLOWED`, `DAILY_LIMIT_REACHED`, ...) and what it is worth.
 */
export class ValidateCodeUseCase {
  constructor(private readonly deps: LookupDeps & Pick<RewardsDeps, 'velocity'>) {}

  async execute(input: ValidateCodeInput, ctx: ActorContext): AsyncResult<CodeValidationDto> {
    const orgId = requireMember(ctx, PERMISSIONS.voucherRedeem);
    if (!orgId.ok) return orgId;
    const parsed = parseInput(ValidateCodeInputSchema, input);
    if (!parsed.ok) return parsed;
    const v = parsed.value;
    const now = ctx.clock.now();
    const rate = await withinRate(this.deps, v, now);
    if (!rate.ok) return rate;
    if (!rate.value) return err(RewardsErrors.ValidationRateLimited());
    return validateCode(this.deps, orgId.value, v, now);
  }
}

export async function validateCode(
  deps: LookupDeps,
  organizationId: OrganizationId,
  v: {
    readonly code: string;
    readonly route: 'cart' | 'after_billing';
    readonly cart?: Parameters<typeof cartFacts>[0] | undefined;
    readonly customerId?: string | null | undefined;
    readonly branchId?: string | null | undefined;
  },
  now: Date,
  invoiceId: string | null = null,
): AsyncResult<CodeValidationDto> {
  const code = normalizeCode(v.code);
  const cart = v.cart === undefined ? null : cartFacts(v.cart, deps.config.currency, now);
  if (cart !== null && !cart.ok) return cart;
  const customer = v.customerId ?? v.cart?.customerId ?? null;
  const inspection = await inspectCode(deps, {
    organizationId,
    code,
    route: v.route,
    cart: cart?.value ?? null,
    customerId: customer === null ? null : asId(customer),
    branchId: v.branchId ?? v.cart?.branchId ?? null,
    appliedCampaignIds: v.cart?.appliedCampaignIds ?? [],
    invoiceId,
    now,
  });
  if (!inspection.ok) return inspection;
  const found = inspection.value;
  if (found === null) {
    return ok({
      code,
      valid: false,
      reasons: ['CODE_NOT_FOUND'],
      kind: null,
      id: null,
      campaignId: null,
      campaignName: null,
      amount: null,
      freeDelivery: false,
      treatment: null,
      expiresAt: null,
    });
  }
  const expiresAt = found.kind === 'voucher' ? found.voucher.expiresAt : found.coupon.expiresAt;
  return ok({
    code,
    valid: found.verdict.usable,
    reasons: [...found.verdict.reasons],
    kind: found.kind,
    id: found.kind === 'voucher' ? found.voucher.id : found.coupon.id,
    campaignId: found.campaign.id,
    campaignName: found.campaign.name,
    amount: moneyOrNull(found.verdict.discount),
    freeDelivery: found.freeDelivery,
    treatment: found.verdict.treatment,
    expiresAt: expiresAt?.toISOString() ?? null,
  });
}
