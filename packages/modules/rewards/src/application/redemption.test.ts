import { asId, type CustomerId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { parseVoucherQr } from '../domain/qr';
import { KIT_BRANCH, createRewardsTestKit, type RewardsTestKit } from '../infrastructure/test-kit';

const ALICE: CustomerId = asId('e0000000-0000-4000-8000-00000000000a');
const BOB: CustomerId = asId('e0000000-0000-4000-8000-00000000000b');
const ALICE_USER: UserId = asId('f0000000-0000-4000-8000-00000000000a');
const inv = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cart = (rupees: number, extra: Record<string, unknown> = {}) => ({
  total: { amount: String(rupees * 100), currency: 'INR' },
  branchId: KIT_BRANCH,
  customerId: ALICE,
  ...extra,
});

async function voucherFor(kit: RewardsTestKit, settings: Parameters<RewardsTestKit['activeCampaign']>[0] = {}) {
  await kit.activeCampaign(settings);
  await kit.issueInvoice({ id: inv(1), number: 'INV/1', customerId: ALICE, total: 600 });
  const voucher = [...kit.store.vouchers.values()][0];
  if (!voucher) throw new Error('no voucher');
  return voucher;
}

const TEN_OFF = {
  v: 1,
  rules: [
    {
      id: 'ten',
      name: '10% off above ₹500',
      priority: 1,
      when: { all: [{ type: 'invoice_total', gte: '50000' }] },
      then: [{ type: 'percentage_discount', basisPoints: 1000, maxDiscount: '20000' }],
    },
  ],
};

describe('ValidateCode', () => {
  it('values a voucher on a cart and explains every refusal', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit);
    const valid = await kit.module.useCases.validateCode.execute({ code: voucher.code.toLowerCase(), cart: cart(1000) }, kit.ctx());
    expect(valid.ok && valid.value).toMatchObject({ valid: true, kind: 'voucher', amount: { amount: '10000' }, treatment: 'discount_allowed' });
    const missing = await kit.module.useCases.validateCode.execute({ code: 'NOPE-NOPE' }, kit.ctx());
    expect(missing.ok && missing.value).toMatchObject({ valid: false, reasons: ['CODE_NOT_FOUND'], kind: null });
    const other = await kit.module.useCases.validateCode.execute({ code: voucher.code, cart: cart(1000, { customerId: BOB }) }, kit.ctx());
    expect(other.ok && other.value.reasons).toEqual(['NOT_FOR_CUSTOMER']);
    kit.clock.advanceDays(31);
    const expired = await kit.module.useCases.validateCode.execute({ code: voucher.code, cart: cart(1000) }, kit.ctx());
    expect(expired.ok && expired.value.reasons).toEqual(['EXPIRED']);
  });

  it('computes coupon discounts from the campaign rules and rate-limits a device', async () => {
    const kit = createRewardsTestKit({ config: { validationsPerHour: 2 } });
    const campaignId = await kit.activeCampaign({ rules: TEN_OFF });
    const coupon = await kit.module.useCases.createCoupon.execute({ campaignId, code: 'diwali10', type: 'public' }, kit.ctx());
    expect(coupon.ok && coupon.value).toMatchObject({ code: 'DIWALI10', type: 'public', maxUses: null });
    const small = await kit.module.useCases.validateCode.execute({ code: 'DIWALI10', cart: cart(300), deviceId: 'dev-1' }, kit.ctx());
    expect(small.ok && small.value.reasons).toEqual(['MIN_SPEND_NOT_MET']);
    const big = await kit.module.useCases.validateCode.execute({ code: 'DIWALI10', cart: cart(5000), deviceId: 'dev-1' }, kit.ctx());
    expect(big.ok && big.value).toMatchObject({ valid: true, kind: 'coupon', amount: { amount: '20000' } });
    const limited = await kit.module.useCases.validateCode.execute({ code: 'DIWALI10', cart: cart(5000), deviceId: 'dev-1' }, kit.ctx());
    expect(!limited.ok && limited.error.code).toBe('VALIDATION_RATE_LIMITED');
  });
});

describe('checkout holds (ApplyRewardToCart → InvoiceIssued)', () => {
  it('holds a voucher for one invoice, refuses a second counter, and redeems it when the invoice is issued', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit);
    const held = await kit.module.useCases.applyRewardToCart.execute(
      { code: voucher.code, invoiceId: inv(100), idempotencyKey: 'checkout-100:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(held.ok && held.value).toMatchObject({ kind: 'voucher', status: 'held', amount: { amount: '10000' }, treatment: 'discount_allowed' });
    const replay = await kit.module.useCases.applyRewardToCart.execute(
      { code: voucher.code, invoiceId: inv(100), idempotencyKey: 'checkout-100:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(replay.ok && held.ok && replay.value.reservationId).toBe(held.ok ? held.value.reservationId : '');
    const elsewhere = await kit.module.useCases.applyRewardToCart.execute(
      { code: voucher.code, invoiceId: inv(101), idempotencyKey: 'checkout-101:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(!elsewhere.ok && elsewhere.error.code).toBe('CODE_RESERVED');
    await kit.issueInvoice({ id: inv(100), number: 'INV/100', customerId: ALICE, total: 900 });
    expect(kit.store.vouchers.get(voucher.id)).toMatchObject({ status: 'redeemed', redeemedInvoiceId: inv(100), redeemedBranchId: KIT_BRANCH });
    expect(kit.bus.ofName('VoucherRedeemed')[0]?.payload).toMatchObject({ voucherId: voucher.id, accountingTreatment: 'discount_allowed', value: { amount: '10000' } });
  });

  it('releases a hold so another checkout may use the code', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit);
    const held = await kit.module.useCases.applyRewardToCart.execute(
      { code: voucher.code, invoiceId: inv(102), idempotencyKey: 'checkout-102:code', cart: cart(1000) },
      kit.ctx(),
    );
    if (!held.ok) throw new Error('setup');
    const released = await kit.module.useCases.releaseReservation.execute({ reservationId: held.value.reservationId }, kit.ctx());
    expect(released.ok && released.value.status).toBe('released');
    const again = await kit.module.useCases.applyRewardToCart.execute(
      { code: voucher.code, invoiceId: inv(103), idempotencyKey: 'checkout-103:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(again.ok).toBe(true);
  });

  it('records coupon uses on issue and exhausts single-use coupons', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign({ rules: TEN_OFF });
    await kit.module.useCases.createCoupon.execute({ campaignId, code: 'ONCE-ONLY', type: 'single' }, kit.ctx());
    const held = await kit.module.useCases.applyRewardToCart.execute(
      { code: 'ONCE-ONLY', invoiceId: inv(104), idempotencyKey: 'checkout-104:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(held.ok && held.value.amount).toEqual({ amount: '10000', currency: 'INR' });
    const second = await kit.module.useCases.applyRewardToCart.execute(
      { code: 'ONCE-ONLY', invoiceId: inv(105), idempotencyKey: 'checkout-105:code', cart: cart(1000) },
      kit.ctx(),
    );
    expect(!second.ok && second.error.code).toBe('CODE_RESERVED');
    await kit.issueInvoice({ id: inv(104), number: 'INV/104', customerId: ALICE, total: 900 });
    expect(kit.bus.ofName('CouponRedeemed')[0]?.payload).toMatchObject({ invoiceId: inv(104), discount: { amount: '10000' } });
    expect([...kit.store.coupons.values()][0]).toMatchObject({ usedCount: 1, status: 'exhausted' });
    const later = await kit.module.useCases.validateCode.execute({ code: 'ONCE-ONLY', cart: cart(1000) }, kit.ctx());
    expect(later.ok && later.value.reasons).toContain('USAGE_LIMIT_REACHED');
  });
});

describe('RedeemVoucher (after billing)', () => {
  it('redeems a promotional voucher from its signed QR, idempotently, exactly once', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit, { accountingTreatment: 'promotional_expense' });
    kit.linkCustomer(ALICE, ALICE_USER);
    const qr = await kit.module.queries.getVoucherQr.execute({ voucherId: voucher.id }, kit.customerCtx(ALICE_USER));
    if (!qr.ok) throw new Error('qr');
    const redeemed = await kit.module.useCases.redeemVoucher.execute(
      { qrPayload: qr.value.payload, invoiceId: inv(200), branchId: KIT_BRANCH, idempotencyKey: 'redeem-200' },
      kit.ctx({ permissions: ['voucher.redeem'] }),
    );
    expect(redeemed.ok && redeemed.value).toMatchObject({ voucherId: voucher.id, treatment: 'promotional_expense', replayed: false });
    const replay = await kit.module.useCases.redeemVoucher.execute(
      { qrPayload: qr.value.payload, invoiceId: inv(200), branchId: KIT_BRANCH, idempotencyKey: 'redeem-200' },
      kit.ctx(),
    );
    expect(replay.ok && replay.value.replayed).toBe(true);
    const twice = await kit.module.useCases.redeemVoucher.execute(
      { code: voucher.code, invoiceId: inv(201), branchId: KIT_BRANCH, idempotencyKey: 'redeem-201' },
      kit.ctx(),
    );
    expect(!twice.ok && twice.error.code).toBe('ALREADY_REDEEMED');
    expect(kit.bus.ofName('VoucherRedeemed')).toHaveLength(1);
  });

  it('rejects a tampered QR and a discount voucher after billing', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit);
    kit.linkCustomer(ALICE, ALICE_USER);
    const qr = await kit.module.queries.getVoucherQr.execute({ voucherId: voucher.id }, kit.customerCtx(ALICE_USER));
    if (!qr.ok) throw new Error('qr');
    const parsed = parseVoucherQr(qr.value.payload);
    const forged = `${qr.value.payload.slice(0, -3)}${parsed?.signature.endsWith('AAA') ? 'BBB' : 'AAA'}`;
    const tampered = await kit.module.useCases.redeemVoucher.execute({ qrPayload: forged, idempotencyKey: 'redeem-forged' }, kit.ctx());
    expect(!tampered.ok && tampered.error.code).toBe('VOUCHER_QR_INVALID');
    const route = await kit.module.useCases.redeemVoucher.execute({ qrPayload: qr.value.payload, invoiceId: inv(202), idempotencyKey: 'redeem-202' }, kit.ctx());
    expect(!route.ok && route.error.code).toBe('REDEMPTION_ROUTE_MISMATCH');
    const cashierless = await kit.module.useCases.redeemVoucher.execute({ code: voucher.code, idempotencyKey: 'redeem-x-1' }, kit.ctx({ permissions: ['campaign.view'] }));
    expect(!cashierless.ok && cashierless.error.code).toBe('FORBIDDEN');
  });
});

describe('expiry jobs', () => {
  it('reminds once before expiry and expires afterwards', async () => {
    const kit = createRewardsTestKit();
    const voucher = await voucherFor(kit);
    kit.clock.set('2026-04-29T09:00:00.000Z');
    expect(await kit.module.useCases.sendExpiryReminders.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { reminded: 1 } });
    expect(await kit.module.useCases.sendExpiryReminders.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { reminded: 0 } });
    expect(kit.bus.ofName('VoucherExpiring')[0]?.payload).toMatchObject({ voucherId: voucher.id, expiresAt: '2026-05-01T09:00:00.000Z' });
    kit.clock.set('2026-05-01T09:00:00.000Z');
    expect(await kit.module.useCases.expireVouchers.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { expired: 1 } });
    expect(kit.store.vouchers.get(voucher.id)?.status).toBe('expired');
    expect(kit.bus.ofName('VoucherExpired')).toHaveLength(1);
    expect(await kit.module.useCases.expireVouchers.execute({}, kit.ctx())).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('bulk codes', () => {
  it('generates vouchers in chunks, exports a CSV and lets a customer claim one', async () => {
    const kit = createRewardsTestKit({ config: { jobChunksPerRun: 2 } });
    const campaignId = await kit.activeCampaign();
    const job = await kit.module.useCases.startCodeGeneration.execute(
      { campaignId, kind: 'voucher', count: 2500, prefix: 'FLYER', voucherValue: { amount: '5000', currency: 'INR' } },
      kit.ctx(),
    );
    if (!job.ok) throw new Error(job.error.code);
    expect(job.value).toMatchObject({ status: 'queued', count: 2500 });
    expect(await kit.module.useCases.runCodeGeneration.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { processed: 1, completed: 0 } });
    expect(await kit.module.useCases.runCodeGeneration.execute({}, kit.serviceCtx())).toEqual({ ok: true, value: { processed: 1, completed: 1 } });
    const done = await kit.module.queries.getCodeJob.execute({ jobId: job.value.id }, kit.ctx());
    expect(done.ok && done.value).toMatchObject({ status: 'completed', generated: 2500 });
    const file = done.ok && done.value.fileId !== null ? kit.fakes.codeExports.files.get(done.value.fileId) : undefined;
    const rows = file?.csv.trim().split('\r\n') ?? [];
    expect(rows[0]).toBe('code,value,expires_at,qr_payload');
    expect(rows).toHaveLength(2501);
    const code = rows[1]?.split(',')[0] ?? '';
    expect(code).toMatch(/^FLYER-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
    kit.linkCustomer(BOB, asId('f0000000-0000-4000-8000-00000000000b'));
    const claimed = await kit.module.useCases.claimVoucherCode.execute(
      { organizationId: 'a0000000-0000-4000-8000-000000000001', code },
      kit.customerCtx(asId('f0000000-0000-4000-8000-00000000000b')),
    );
    expect(claimed.ok && claimed.value).toMatchObject({ status: 'claimed', customerId: BOB });
    expect(kit.bus.ofName('VoucherIssued').some((e) => e.payload.customerId === BOB)).toBe(true);
  });

  it('refuses coupon jobs and coupons for a campaign without a checkout action', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign();
    const job = await kit.module.useCases.startCodeGeneration.execute({ campaignId, kind: 'coupon', count: 10 }, kit.ctx());
    expect(!job.ok && job.error.code).toBe('CODE_INVALID');
    const coupon = await kit.module.useCases.createCoupon.execute({ campaignId, code: 'NO-DISCOUNT', type: 'public' }, kit.ctx());
    expect(!coupon.ok && coupon.error.code).toBe('CODE_INVALID');
  });

  it('pauses coupons with optimistic concurrency', async () => {
    const kit = createRewardsTestKit();
    const campaignId = await kit.activeCampaign({ rules: TEN_OFF });
    const coupon = await kit.module.useCases.createCoupon.execute({ campaignId, code: 'PAUSE-ME', type: 'multi', maxUses: 10 }, kit.ctx());
    if (!coupon.ok) throw new Error('setup');
    const paused = await kit.module.useCases.setCouponStatus.execute({ couponId: coupon.value.id, status: 'paused', expectedVersion: 1 }, kit.ctx());
    expect(paused.ok && paused.value).toMatchObject({ status: 'paused', version: 2 });
    const stale = await kit.module.useCases.setCouponStatus.execute({ couponId: coupon.value.id, status: 'active', expectedVersion: 1 }, kit.ctx());
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const taken = await kit.module.useCases.createCoupon.execute({ campaignId, code: 'PAUSE-ME', type: 'public' }, kit.ctx());
    expect(!taken.ok && taken.error.code).toBe('CODE_TAKEN');
    const list = await kit.module.queries.listCoupons.execute({ campaignId }, kit.ctx());
    expect(list.ok && list.value.items.map((c) => c.code)).toEqual(['PAUSE-ME']);
  });
});
