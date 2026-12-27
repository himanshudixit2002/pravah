import { Money, asId, type CustomerId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { changeCouponStatus, createCoupon, remainingUses, type CouponProps } from './coupon';
import {
  BRANCH,
  CAMPAIGN_ID,
  CUSTOMER,
  NOW,
  ORG,
  OTHER_BRANCH,
  OTHER_CUSTOMER,
  campaignProps,
  facts,
  inr,
} from './fixtures';
import { allowedRoutes, checkCouponUse, checkVoucherUse, reasonError, reasonsFromEvaluation, REDEMPTION_REASONS } from './redemption';
import { defaultRegistries } from './rules/defaults';
import { evaluate } from './rules/evaluate';
import { type RuleSet } from './rules/types';
import { applyVoucherEvent, isPastExpiry, voucherStatusMachine, type VoucherProps } from './voucher';

function voucher(overrides: Partial<VoucherProps> = {}): VoucherProps {
  return {
    id: asId('dddddddd-1111-4111-8111-111111111111'),
    organizationId: ORG,
    campaignId: CAMPAIGN_ID,
    code: 'GOLD-ABCDEFGHJK',
    codeType: 'customer_bound',
    status: 'issued',
    customerId: CUSTOMER,
    value: inr(200),
    giftId: null,
    tierKey: 'gold',
    issuedAt: NOW,
    claimedAt: null,
    redeemedAt: null,
    expiresAt: new Date('2026-05-01T00:00:00Z'),
    revokedAt: null,
    revokeReason: null,
    sourceType: 'invoice',
    sourceId: null,
    sourceInvoiceId: null,
    redeemedInvoiceId: null,
    redeemedBranchId: null,
    qrSignature: null,
    grantId: null,
    jobId: null,
    expiryRemindedAt: null,
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

const cartCampaign = campaignProps();

function voucherVerdict(v: VoucherProps, overrides: Partial<Parameters<typeof checkVoucherUse>[0]> = {}) {
  return checkVoucherUse({
    voucher: v,
    campaign: cartCampaign,
    now: NOW,
    customerId: CUSTOMER,
    branchId: BRANCH,
    route: 'cart',
    heldByOther: null,
    applied: [],
    billTotal: inr(1000),
    ...overrides,
  });
}

describe('voucher lifecycle', () => {
  it('has the documented machine and stamps transitions', () => {
    expect(voucherStatusMachine.edges().length).toBe(12);
    expect(voucherStatusMachine.isTerminal('redeemed')).toBe(true);
    const claimed = applyVoucherEvent(voucher(), 'claim', NOW, null);
    expect(claimed.ok && claimed.value.voucher).toMatchObject({ status: 'claimed', claimedAt: NOW, version: 2 });
    expect(claimed.ok && claimed.value.transition).toMatchObject({ from: 'issued', to: 'claimed' });
    const redeemed = applyVoucherEvent(voucher({ status: 'generated', customerId: null }), 'redeem', NOW, null, { redeemedInvoiceId: 'inv' });
    expect(redeemed.ok && redeemed.value.voucher).toMatchObject({ status: 'redeemed', redeemedAt: NOW, redeemedInvoiceId: 'inv' });
    const again = applyVoucherEvent(voucher({ status: 'redeemed' }), 'redeem', NOW, null);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(applyVoucherEvent(voucher({ status: 'expired' }), 'revoke', NOW, null).ok).toBe(false);
  });

  it('knows when a voucher is past its expiry', () => {
    expect(isPastExpiry(voucher(), NOW)).toBe(false);
    expect(isPastExpiry(voucher({ expiresAt: NOW }), NOW)).toBe(true);
    expect(isPastExpiry(voucher({ expiresAt: null }), NOW)).toBe(false);
  });
});

describe('checkVoucherUse', () => {
  it('accepts a valid voucher and caps the discount at the bill', () => {
    expect(voucherVerdict(voucher())).toMatchObject({ usable: true, reasons: [], treatment: 'discount_allowed' });
    expect(voucherVerdict(voucher(), { billTotal: inr(150) }).discount?.equals(inr(150))).toBe(true);
  });

  it('reports each blocking reason', () => {
    expect(voucherVerdict(voucher({ status: 'redeemed' })).reasons).toEqual(['ALREADY_REDEEMED']);
    expect(voucherVerdict(voucher({ status: 'revoked' })).reasons).toEqual(['REVOKED']);
    expect(voucherVerdict(voucher({ expiresAt: new Date('2026-03-01T00:00:00Z') })).reasons).toEqual(['EXPIRED']);
    expect(voucherVerdict(voucher(), { customerId: OTHER_CUSTOMER }).reasons).toEqual(['NOT_FOR_CUSTOMER']);
    expect(voucherVerdict(voucher(), { heldByOther: asId('eeeeeeee-1111-4111-8111-111111111111') }).reasons).toEqual(['CODE_RESERVED']);
    expect(voucherVerdict(voucher(), { route: 'after_billing', billTotal: null }).reasons).toEqual(['ROUTE_MISMATCH']);
    const branchOnly = campaignProps({ eligibility: { branchIds: [OTHER_BRANCH], productIds: [], categoryIds: [], segmentIds: [] } });
    expect(voucherVerdict(voucher(), { campaign: branchOnly }).reasons).toEqual(['BRANCH_NOT_ELIGIBLE']);
    expect(voucherVerdict(voucher(), { billTotal: Money.zero('INR') }).reasons).toEqual(['NOT_APPLICABLE']);
  });

  it('accepts possession alone (QR or code) when the customer is not identified', () => {
    expect(voucherVerdict(voucher(), { customerId: null }).usable).toBe(true);
  });

  it('checks stacking against rewards already on the cart', () => {
    const exclusive = campaignProps({ stacking: 'exclusive' }, { id: asId('cccccccc-2222-4222-8222-222222222222') });
    const verdict = voucherVerdict(voucher({ campaignId: exclusive.id }), {
      campaign: exclusive,
      applied: [{ campaignId: 'other', stacking: 'allow', priority: 1 }],
    });
    expect(verdict.reasons).toEqual(['STACKING_NOT_ALLOWED']);
  });

  it('maps the campaign treatment to the routes it allows (ADR-0101)', () => {
    expect(allowedRoutes('discount_allowed')).toEqual(['cart']);
    expect(allowedRoutes('promotional_expense')).toEqual(['cart', 'after_billing']);
    const promo = campaignProps({ accountingTreatment: 'promotional_expense' });
    expect(voucherVerdict(voucher(), { campaign: promo, route: 'after_billing', billTotal: null })).toMatchObject({
      usable: true,
      treatment: 'promotional_expense',
    });
    const tender = voucherVerdict(voucher(), { campaign: promo, billTotal: inr(120) });
    expect(tender).toMatchObject({ usable: true, treatment: 'promotional_expense' });
    expect(tender.discount?.equals(inr(120))).toBe(true);
  });
});

const TEN_OFF: RuleSet = {
  v: 1,
  rules: [
    {
      id: 'ten-off',
      name: '10% off above ₹500',
      priority: 1,
      when: { all: [{ type: 'invoice_total', gte: '50000' }, { type: 'branch', branchIds: [BRANCH] }] },
      then: [{ type: 'percentage_discount', basisPoints: 1000, maxDiscount: '15000' }],
    },
  ],
};

function coupon(overrides: Partial<CouponProps> = {}): CouponProps {
  const created = createCoupon({
    id: asId('ffffffff-1111-4111-8111-111111111111'),
    organizationId: ORG,
    campaignId: CAMPAIGN_ID,
    code: 'DIWALI10',
    type: 'public',
    maxUses: null,
    customerId: null,
    discount: TEN_OFF,
    expiresAt: null,
    now: NOW,
    actorId: null,
  });
  if (!created.ok) throw new Error('fixture');
  return { ...created.value, ...overrides };
}

function couponVerdict(c: CouponProps, overrides: Partial<Parameters<typeof checkCouponUse>[0]> = {}, rupees = 1000, branch = BRANCH) {
  const f = facts({ lines: [], total: inr(rupees), branchId: branch });
  const evaluation = evaluate(c.discount ?? TEN_OFF, f, { now: NOW, timezone: 'Asia/Kolkata', currency: 'INR', stage: 'checkout' }, defaultRegistries());
  return checkCouponUse({
    coupon: c,
    campaign: campaignProps({ rules: TEN_OFF }),
    now: NOW,
    customerId: CUSTOMER,
    branchId: branch,
    activeHolds: 0,
    customerUses: 0,
    dayUses: 0,
    applied: [],
    evaluation,
    billTotal: inr(rupees),
    ...overrides,
  });
}

describe('coupons', () => {
  it('enforce type rules on creation', () => {
    const make = (type: CouponProps['type'], maxUses: number | null, customerId: CustomerId | null, code = 'SAVE-100') =>
      createCoupon({ id: asId('ffffffff-2222-4222-8222-222222222222'), organizationId: ORG, campaignId: CAMPAIGN_ID, code, type, maxUses, customerId, discount: null, expiresAt: null, now: NOW, actorId: null });
    expect(make('single', 5, null)).toMatchObject({ ok: true, value: { maxUses: 1 } });
    expect(make('multi', 1, null).ok).toBe(false);
    expect(make('customer_bound', null, null).ok).toBe(false);
    expect(make('customer_bound', null, CUSTOMER)).toMatchObject({ ok: true, value: { maxUses: 1 } });
    expect(make('public', null, CUSTOMER).ok).toBe(false);
    expect(make('public', null, null, 'no').ok).toBe(false);
  });

  it('change status through the allowed moves only', () => {
    const paused = changeCouponStatus(coupon(), 'paused', NOW);
    expect(paused.ok && paused.value.status).toBe('paused');
    expect(changeCouponStatus(coupon({ status: 'archived' }), 'active', NOW).ok).toBe(false);
    expect(remainingUses(coupon({ maxUses: 5, usedCount: 3 }), 1)).toBe(1);
    expect(remainingUses(coupon(), 9)).toBeNull();
  });

  it('compute the discount from the coupon rules, capped', () => {
    const verdict = couponVerdict(coupon());
    expect(verdict).toMatchObject({ usable: true, treatment: 'discount_allowed' });
    expect(verdict.discount?.equals(inr(100))).toBe(true);
    expect(couponVerdict(coupon(), {}, 5000).discount?.equals(inr(150))).toBe(true);
  });

  it('explain min spend, branch and limits', () => {
    expect(couponVerdict(coupon(), {}, 400).reasons).toEqual(['MIN_SPEND_NOT_MET']);
    expect(couponVerdict(coupon(), {}, 1000, OTHER_BRANCH).reasons).toEqual(['BRANCH_NOT_ELIGIBLE']);
    expect(couponVerdict(coupon({ maxUses: 2, usedCount: 2 })).reasons).toEqual(['USAGE_LIMIT_REACHED']);
    expect(couponVerdict(coupon({ maxUses: 2, usedCount: 1 }), { activeHolds: 1 }).reasons).toEqual(['CODE_RESERVED']);
    expect(couponVerdict(coupon({ expiresAt: new Date('2026-03-31T00:00:00Z') })).reasons).toEqual(['EXPIRED']);
    expect(couponVerdict(coupon({ status: 'paused' })).reasons).toEqual(['CAMPAIGN_INACTIVE']);
    expect(couponVerdict(coupon(), { campaign: campaignProps({ rules: TEN_OFF }, { status: 'paused' }) }).reasons).toEqual(['CAMPAIGN_INACTIVE']);
    expect(couponVerdict(coupon(), { campaign: campaignProps({ rules: TEN_OFF, perDayLimit: 3 }), dayUses: 3 }).reasons).toEqual([
      'DAILY_LIMIT_REACHED',
    ]);
    expect(couponVerdict(coupon(), { campaign: campaignProps({ rules: TEN_OFF, perCustomerLimit: 1 }), customerUses: 1 }).reasons).toEqual([
      'PER_CUSTOMER_LIMIT_REACHED',
    ]);
    expect(couponVerdict(coupon(), { campaign: campaignProps({ rules: TEN_OFF, perCustomerLimit: 1 }), customerId: null }).reasons).toEqual([
      'CUSTOMER_REQUIRED',
    ]);
    expect(couponVerdict(coupon(), { campaign: campaignProps({ rules: TEN_OFF, budget: inr(50) }) }).reasons).toEqual(['BUDGET_EXHAUSTED']);
  });

  it('bind customer coupons to their customer', () => {
    const bound = coupon({ type: 'customer_bound', customerId: CUSTOMER, maxUses: 1 });
    expect(couponVerdict(bound).usable).toBe(true);
    expect(couponVerdict(bound, { customerId: OTHER_CUSTOMER }).reasons).toEqual(['NOT_FOR_CUSTOMER']);
    expect(couponVerdict(bound, { customerId: null }).reasons).toEqual(['CUSTOMER_REQUIRED']);
  });
});

describe('reasons', () => {
  it('fall back to NOT_APPLICABLE and map every reason to an error', () => {
    const evaluation = evaluate(
      { v: 1, rules: [{ id: 'x', name: 'X', priority: 1, when: { type: 'first_purchase' }, then: [{ type: 'free_delivery' }] }] },
      facts(),
      { now: NOW, timezone: 'Asia/Kolkata', currency: 'INR', stage: 'checkout' },
    );
    expect(reasonsFromEvaluation(evaluation)).toEqual(['NOT_APPLICABLE']);
    for (const reason of REDEMPTION_REASONS) expect(reasonError(reason).code.length).toBeGreaterThan(3);
    expect(reasonError('ALREADY_REDEEMED').code).toBe('ALREADY_REDEEMED');
    expect(reasonError('EXPIRED').code).toBe('EXPIRED');
  });
});
