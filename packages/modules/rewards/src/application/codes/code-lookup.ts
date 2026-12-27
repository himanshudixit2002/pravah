import { Money, asId, err, ok, type AsyncResult, type CustomerId, type DomainError, type OrganizationId, type Result } from '@pravah/kernel';
import { type CampaignProps } from '../../domain/campaign/campaign';
import { type CouponProps } from '../../domain/coupon';
import { RewardsErrors } from '../../domain/errors';
import {
  checkCouponUse,
  checkVoucherUse,
  type AppliedReward,
  type RedemptionRoute,
  type UseVerdict,
} from '../../domain/redemption';
import { evaluate } from '../../domain/rules/evaluate';
import { type Facts, type LineFact, type PurchaseFacts } from '../../domain/rules/types';
import { localDate } from '../../domain/time';
import { type VoucherProps } from '../../domain/voucher';
import { type CartInput } from '../../contracts/codes';
import { type RewardsDeps } from '../deps';
import { moneyFrom } from '../validate';
import { customerRuleFacts } from '../evaluation/facts';

export type LookupDeps = Pick<
  RewardsDeps,
  'vouchers' | 'coupons' | 'campaigns' | 'redemptions' | 'customers' | 'purchases' | 'registries' | 'config'
>;

/** A code found in the organization, with its campaign and the verdict for this use. */
export type CodeInspection =
  | {
      readonly kind: 'voucher';
      readonly voucher: VoucherProps;
      readonly coupon: null;
      readonly campaign: CampaignProps;
      readonly verdict: UseVerdict;
      readonly freeDelivery: false;
    }
  | {
      readonly kind: 'coupon';
      readonly voucher: null;
      readonly coupon: CouponProps;
      readonly campaign: CampaignProps;
      readonly verdict: UseVerdict;
      readonly freeDelivery: boolean;
    };

export interface InspectRequest {
  readonly organizationId: OrganizationId;
  readonly code: string;
  readonly route: RedemptionRoute;
  readonly cart: PurchaseFacts | null;
  readonly customerId: CustomerId | null;
  readonly branchId: string | null;
  readonly appliedCampaignIds: readonly string[];
  /** The checkout's invoice (its own hold on the code is not "another" hold). */
  readonly invoiceId: string | null;
  readonly now: Date;
}

/** The cart as purchase facts (amounts as priced, before coupons and vouchers). */
export function cartFacts(cart: CartInput, currency: string, now: Date): Result<PurchaseFacts, DomainError> {
  const total = moneyFrom(cart.total, currency, 'cart.total');
  if (!total.ok) return total;
  const lines: LineFact[] = [];
  for (const [i, line] of (cart.lines ?? []).entries()) {
    const lineTotal = moneyFrom(line.total, currency, `cart.lines.${i}.total`);
    if (!lineTotal.ok) return lineTotal;
    lines.push({
      productId: line.productId,
      variantId: line.variantId ?? null,
      categoryId: line.categoryId,
      quantityScaled: BigInt(line.quantityScaled),
      total: lineTotal.value,
    });
  }
  return ok({ total: total.value, lines, paymentMethods: [], branchId: cart.branchId ?? null, occurredAt: now });
}

async function appliedRewards(deps: LookupDeps, org: OrganizationId, ids: readonly string[]): AsyncResult<AppliedReward[]> {
  const out: AppliedReward[] = [];
  for (const id of ids) {
    const campaign = await deps.campaigns.findById(org, asId(id));
    if (!campaign.ok) return campaign;
    const p = campaign.value?.snapshot();
    if (p) out.push({ campaignId: p.id, stacking: p.stacking, priority: p.priority });
  }
  return ok(out);
}

async function couponFacts(deps: LookupDeps, request: InspectRequest, campaign: CampaignProps): AsyncResult<Facts> {
  const purchase = request.cart ?? {
    total: Money.zero(campaign.currency),
    lines: [],
    paymentMethods: [],
    branchId: request.branchId,
    occurredAt: request.now,
  };
  if (request.customerId === null) return ok({ source: { kind: 'cart', referralRole: null }, purchase, customer: null });
  const profile = await deps.customers.forCustomer(request.organizationId, request.customerId);
  if (!profile.ok) return profile;
  const prior = await deps.purchases.priorFacts(
    request.organizationId,
    request.customerId,
    { issuedAt: request.now, invoiceId: request.invoiceId ?? '' },
    campaign.currency,
  );
  if (!prior.ok) return prior;
  return ok({
    source: { kind: 'cart', referralRole: null },
    purchase,
    customer: customerRuleFacts(request.customerId, prior.value, profile.value, campaign.currency),
  });
}

/**
 * Finds a code (vouchers first, then coupons), loads its campaign and live usage, and decides whether
 * this use is allowed, with the reasons and the amount. `null` when the code does not exist here.
 * Shared by `ValidateCode`, `ApplyRewardToCart` and `RedeemVoucher`, so all three agree.
 */
export async function inspectCode(deps: LookupDeps, request: InspectRequest): AsyncResult<CodeInspection | null> {
  const org = request.organizationId;
  const applied = await appliedRewards(deps, org, request.appliedCampaignIds);
  if (!applied.ok) return applied;
  const voucher = await deps.vouchers.findByCode(org, request.code);
  if (!voucher.ok) return voucher;
  const coupon = voucher.value === null ? await deps.coupons.findByCode(org, request.code) : ok(null);
  if (!coupon.ok) return coupon;
  const target = voucher.value ?? coupon.value;
  if (target === null) return ok(null);
  const campaign = await deps.campaigns.findById(org, target.campaignId);
  if (!campaign.ok) return campaign;
  if (campaign.value === null) return err(RewardsErrors.CampaignNotFound({ campaignId: target.campaignId }));
  const props = campaign.value.snapshot();
  const day = localDate(request.now, props.schedule.timezone);
  if (voucher.value !== null) {
    const usage = await deps.redemptions.usage(
      org,
      { kind: 'voucher', id: voucher.value.id, campaignId: props.id },
      request.customerId,
      request.invoiceId,
      day,
      request.now,
    );
    if (!usage.ok) return usage;
    const verdict = checkVoucherUse({
      voucher: voucher.value,
      campaign: props,
      now: request.now,
      customerId: request.customerId,
      branchId: request.branchId,
      route: request.route,
      heldByOther: usage.value.heldByOther,
      applied: applied.value,
      billTotal: request.route === 'cart' ? (request.cart?.total ?? null) : null,
    });
    return ok({ kind: 'voucher', voucher: voucher.value, coupon: null, campaign: props, verdict, freeDelivery: false });
  }
  if (coupon.value === null) return ok(null);
  const usage = await deps.redemptions.usage(
    org,
    { kind: 'coupon', id: coupon.value.id, campaignId: props.id },
    request.customerId,
    request.invoiceId,
    day,
    request.now,
  );
  if (!usage.ok) return usage;
  const facts = await couponFacts(deps, request, props);
  if (!facts.ok) return facts;
  const evaluation = evaluate(
    coupon.value.discount ?? props.rules,
    facts.value,
    { now: request.now, timezone: props.schedule.timezone, currency: props.currency, stage: 'checkout' },
    deps.registries,
  );
  const verdict = checkCouponUse({
    coupon: coupon.value,
    campaign: props,
    now: request.now,
    customerId: request.customerId,
    branchId: request.branchId,
    activeHolds: usage.value.activeHolds,
    customerUses: usage.value.customerUses,
    dayUses: usage.value.dayUses,
    applied: applied.value,
    evaluation,
    billTotal: facts.value.purchase.total,
  });
  const freeDelivery = evaluation.rewards.some((g) => g.reward.kind === 'free_delivery');
  return ok({ kind: 'coupon', voucher: null, coupon: coupon.value, campaign: props, verdict, freeDelivery });
}
