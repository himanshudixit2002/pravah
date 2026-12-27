import { asId, type CustomerId, type UserId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { voucherQrMessage } from '../domain/qr';
import { KIT_ORG, createRewardsTestKit, type RewardsTestKit } from '../infrastructure/test-kit';

const ALICE: CustomerId = asId('e0000000-0000-4000-8000-00000000000a');
const BOB: CustomerId = asId('e0000000-0000-4000-8000-00000000000b');
const ALICE_USER: UserId = asId('f0000000-0000-4000-8000-00000000000a');
const BOB_USER: UserId = asId('f0000000-0000-4000-8000-00000000000b');
const FILE = 'c1000000-0000-4000-8000-000000000001';
const inv = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function setup(): Promise<RewardsTestKit> {
  const kit = createRewardsTestKit();
  await kit.activeCampaign();
  kit.linkCustomer(ALICE, ALICE_USER);
  kit.linkCustomer(BOB, BOB_USER);
  return kit;
}

async function walkInInvoice(kit: RewardsTestKit, n: number, rupees = 800): Promise<string> {
  await kit.issueInvoice({ id: inv(n), number: `INV/${n}`, customerId: null, total: rupees });
  const payload = `qr-token-${n}`;
  kit.fakes.invoiceQr.register(payload, KIT_ORG, inv(n));
  return payload;
}

describe('route 1: invoice QR', () => {
  it('auto-matches a verified, low-risk claim and rewards it at once', async () => {
    const kit = await setup();
    const qr = await walkInInvoice(kit, 1);
    const result = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr, deviceId: 'phone-1' }, kit.customerCtx(ALICE_USER));
    expect(result.ok && result.value).toMatchObject({ requiresReview: false, claim: { status: 'auto_matched', method: 'invoice_qr', customerId: ALICE } });
    expect(result.ok && result.value.rewardGrantIds).toHaveLength(1);
    expect(kit.bus.ofName('ClaimSubmitted')[0]?.payload).toMatchObject({ requiresReview: false, riskScore: 0 });
    expect(kit.bus.ofName('ClaimApproved')[0]?.payload.approvedBy).toBe('system:auto_match');
    expect(kit.bus.ofName('RewardGranted').map((e) => [e.payload.sourceType, e.payload.customerId])).toEqual([['claim', ALICE]]);
  });

  it('refuses forged QRs, voided invoices, strangers and duplicates', async () => {
    const kit = await setup();
    const ctx = kit.customerCtx(ALICE_USER);
    const forged = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: 'forged-token' }, ctx);
    expect(!forged.ok && forged.error.code).toBe('CLAIM_QR_INVALID');
    const qr = await walkInInvoice(kit, 2);
    const unlinked = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr }, kit.customerCtx(asId('f0000000-0000-4000-8000-0000000000ee')));
    expect(!unlinked.ok && unlinked.error.code).toBe('CLAIM_CUSTOMER_NOT_LINKED');
    await kit.issueInvoice({ id: inv(3), number: 'INV/3', customerId: BOB, total: 800 });
    kit.fakes.invoiceQr.register('bobs-qr-token-3', KIT_ORG, inv(3));
    const others = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: 'bobs-qr-token-3' }, ctx);
    expect(!others.ok && others.error.code).toBe('CLAIM_INVOICE_MISMATCH');
    expect((await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr }, ctx)).ok).toBe(true);
    const twice = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr }, kit.customerCtx(BOB_USER));
    expect(!twice.ok && twice.error.code).toBe('CLAIM_DUPLICATE');
  });
});

describe('route 2: invoice number', () => {
  it('needs the CAPTCHA and an exact amount and date match', async () => {
    const kit = await setup();
    await walkInInvoice(kit, 4, 1250);
    const ctx = kit.customerCtx(ALICE_USER);
    const base = { organizationId: KIT_ORG, invoiceNumber: 'inv-4', amount: { amount: '125000', currency: 'INR' }, invoiceDate: '2026-04-01' };
    const bot = await kit.module.useCases.submitClaimByInvoiceNumber.execute({ ...base, captchaToken: 'robot' }, ctx);
    expect(!bot.ok && bot.error.code).toBe('CLAIM_CAPTCHA_FAILED');
    const wrongAmount = await kit.module.useCases.submitClaimByInvoiceNumber.execute({ ...base, amount: { amount: '125001', currency: 'INR' }, captchaToken: 'pass' }, ctx);
    expect(!wrongAmount.ok && wrongAmount.error.code).toBe('CLAIM_INVOICE_MISMATCH');
    const unknown = await kit.module.useCases.submitClaimByInvoiceNumber.execute({ ...base, invoiceNumber: 'INV/999', captchaToken: 'pass' }, ctx);
    expect(!unknown.ok && unknown.error.code).toBe('CLAIM_INVOICE_NOT_FOUND');
    const matched = await kit.module.useCases.submitClaimByInvoiceNumber.execute({ ...base, captchaToken: 'pass', deviceId: 'phone-1' }, ctx);
    expect(matched.ok && matched.value).toMatchObject({ requiresReview: false, claim: { status: 'auto_matched', method: 'invoice_number', invoiceId: inv(4) } });
  });
});

describe('route 3: external upload, review and auto-match', () => {
  const external = (overrides: Record<string, unknown> = {}) => ({
    organizationId: KIT_ORG,
    invoiceNumber: 'EXT-77',
    amount: { amount: '90000', currency: 'INR' },
    invoiceDate: '2026-03-30',
    fileIds: [FILE],
    captchaToken: 'pass',
    deviceId: 'phone-1',
    ...overrides,
  });

  it('queues an unverified upload for review with explained risk, then approval rewards it', async () => {
    const kit = await setup();
    kit.fakes.evidence.upload(KIT_ORG, ALICE_USER, FILE);
    const submitted = await kit.module.useCases.submitExternalClaim.execute(external(), kit.customerCtx(ALICE_USER));
    expect(submitted.ok && submitted.value).toMatchObject({ requiresReview: true, rewardGrantIds: [], claim: { status: 'under_review', fileIds: [FILE] } });
    expect(kit.fakes.evidence.attached.get(FILE)).toBe(submitted.ok ? submitted.value.claim.id : '');
    const queue = await kit.module.queries.listClaimsQueue.execute({}, kit.ctx({ permissions: ['claim.review'] }));
    expect(queue.ok && queue.value.items[0]?.riskFactors.map((f) => f.key)).toEqual(['unverified_proof']);
    if (!submitted.ok) return;
    const rejectNoReason = await kit.module.useCases.reviewClaim.execute(
      { claimId: submitted.value.claim.id, expectedVersion: 1, decision: 'reject', reason: 'no' },
      kit.ctx(),
    );
    expect(!rejectNoReason.ok && rejectNoReason.error.code).toBe('VALIDATION_FAILED');
    const approved = await kit.module.useCases.reviewClaim.execute({ claimId: submitted.value.claim.id, expectedVersion: 1, decision: 'approve' }, kit.ctx());
    expect(approved.ok && approved.value).toMatchObject({ status: 'approved', reviewerId: 'a0000000-0000-4000-8000-0000000000aa' });
    expect(kit.bus.ofName('RewardGranted').map((e) => e.payload.sourceType)).toEqual(['claim']);
    const twice = await kit.module.useCases.reviewClaim.execute({ claimId: submitted.value.claim.id, expectedVersion: 2, decision: 'approve' }, kit.ctx());
    expect(!twice.ok && twice.error.code).toBe('CLAIM_ALREADY_DECIDED');
    const notReviewer = await kit.module.useCases.reviewClaim.execute(
      { claimId: submitted.value.claim.id, expectedVersion: 2, decision: 'approve' },
      kit.ctx({ permissions: ['campaign.view'] }),
    );
    expect(!notReviewer.ok && notReviewer.error.code).toBe('FORBIDDEN');
  });

  it('rejects with a reason the customer can read', async () => {
    const kit = await setup();
    kit.fakes.evidence.upload(KIT_ORG, ALICE_USER, FILE);
    const submitted = await kit.module.useCases.submitExternalClaim.execute(external(), kit.customerCtx(ALICE_USER));
    if (!submitted.ok) throw new Error('setup');
    await kit.module.useCases.reviewClaim.execute(
      { claimId: submitted.value.claim.id, expectedVersion: 1, decision: 'reject', reason: 'The photo is unreadable' },
      kit.ctx(),
    );
    const status = await kit.module.queries.getClaimStatus.execute({ claimId: submitted.value.claim.id }, kit.customerCtx(ALICE_USER));
    expect(status.ok && status.value).toMatchObject({ status: 'rejected', decisionReason: 'The photo is unreadable' });
    const notMine = await kit.module.queries.getClaimStatus.execute({ claimId: submitted.value.claim.id }, kit.customerCtx(BOB_USER));
    expect(!notMine.ok && notMine.error.code).toBe('CLAIM_NOT_FOUND');
    expect(kit.bus.ofName('ClaimRejected')[0]?.payload.reason).toBe('The photo is unreadable');
  });

  it('auto-matches queued uploads when the business imports its sales', async () => {
    const kit = await setup();
    kit.fakes.evidence.upload(KIT_ORG, ALICE_USER, FILE);
    const submitted = await kit.module.useCases.submitExternalClaim.execute(external(), kit.customerCtx(ALICE_USER));
    if (!submitted.ok) throw new Error('setup');
    const preview = await kit.module.useCases.importSalesCsv.execute(
      { csv: 'invoice_number,amount,date\nEXT-77,900.00,30/03/2026\nbad,,', dryRun: true },
      kit.ctx({ permissions: ['claim.review'] }),
    );
    expect(preview.ok && preview.value).toMatchObject({ dryRun: true, validRows: 1, inserted: 0, errors: [{ rowNumber: 3 }] });
    const imported = await kit.module.useCases.importSalesCsv.execute({ csv: 'invoice_number,amount,date\nEXT-77,900.00,30/03/2026' }, kit.ctx());
    expect(imported.ok && imported.value).toMatchObject({ inserted: 1, duplicates: 0, matchedClaimIds: [submitted.value.claim.id] });
    expect(kit.store.claims.get(submitted.value.claim.id)?.status).toBe('auto_matched');
    expect(kit.bus.ofName('RewardGranted')).toHaveLength(1);
    const again = await kit.module.useCases.importSalesCsv.execute({ csv: 'invoice_number,amount,date\nEXT-77,900.00,2026-03-30' }, kit.ctx());
    expect(again.ok && again.value).toMatchObject({ inserted: 0, duplicates: 1, matchedClaimIds: [] });
  });

  it('checks files and dates before anything is stored', async () => {
    const kit = await setup();
    const noFiles = await kit.module.useCases.submitExternalClaim.execute(external(), kit.customerCtx(ALICE_USER));
    expect(!noFiles.ok && noFiles.error.code).toBe('CLAIM_FILES_INVALID');
    kit.fakes.evidence.upload(KIT_ORG, ALICE_USER, FILE);
    const future = await kit.module.useCases.submitExternalClaim.execute(external({ invoiceDate: '2026-04-05' }), kit.customerCtx(ALICE_USER));
    expect(!future.ok && future.error.code).toBe('CLAIM_INVOICE_DATE_INVALID');
    expect(kit.store.claims.size).toBe(0);
  });
});

describe('anti-fraud', () => {
  it('routes blocklisted claimants to review and raises a risk signal', async () => {
    const kit = await setup();
    kit.fakes.blocklist.block('device', 'stolen-phone');
    const qr = await walkInInvoice(kit, 10);
    const result = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr, deviceId: 'stolen-phone' }, kit.customerCtx(ALICE_USER));
    expect(result.ok && result.value).toMatchObject({ requiresReview: true, rewardGrantIds: [] });
    expect(kit.fakes.riskSignals.signals).toMatchObject([{ kind: 'claim', subjectType: 'claim', score: 100, source: 'rewards' }]);
  });

  it('refuses claims past the hard velocity limit', async () => {
    const kit = createRewardsTestKit({ config: { velocityLimits: { customerPerDay: 2, devicePerDay: 20, ipPerDay: 60 } } });
    await kit.activeCampaign();
    kit.linkCustomer(ALICE, ALICE_USER);
    for (const n of [20, 21]) {
      const qr = await walkInInvoice(kit, n);
      expect((await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr }, kit.customerCtx(ALICE_USER))).ok).toBe(true);
    }
    const qr = await walkInInvoice(kit, 22);
    const limited = await kit.module.useCases.submitClaimByQr.execute({ qrPayload: qr }, kit.customerCtx(ALICE_USER));
    expect(!limited.ok && limited.error.code).toBe('CLAIM_VELOCITY_EXCEEDED');
    const mine = await kit.module.queries.listMyClaims.execute({}, kit.customerCtx(ALICE_USER));
    expect(mine.ok && mine.value.items).toHaveLength(2);
  });
});

describe('wallet', () => {
  it('lists the customer’s vouchers with a verifiable QR for the active ones', async () => {
    const kit = await setup();
    kit.store.businesses.set(KIT_ORG, { name: 'Chai Point', slug: 'chai-point' });
    await kit.issueInvoice({ id: inv(30), number: 'INV/30', customerId: ALICE, total: 900 });
    await kit.issueInvoice({ id: inv(31), number: 'INV/31', customerId: ALICE, total: 900, issuedAt: new Date('2026-04-01T10:00:00.000Z') });
    const vouchers = [...kit.store.vouchers.values()];
    const second = vouchers[1];
    if (!second) throw new Error('setup');
    kit.store.vouchers.set(second.id, { ...second, status: 'redeemed', redeemedAt: kit.clock.now() });
    const wallet = await kit.module.queries.getWallet.execute({}, kit.customerCtx(ALICE_USER));
    if (!wallet.ok) throw new Error(wallet.error.code);
    expect(wallet.value.active).toHaveLength(1);
    expect(wallet.value.used).toHaveLength(1);
    const active = wallet.value.active[0];
    expect(active).toMatchObject({ organizationName: 'Chai Point', state: 'active', value: { amount: '10000' } });
    const parts = active?.qrPayload?.split('.') ?? [];
    expect(await kit.deps.qrSigner.verify(voucherQrMessage(parts[1] ?? '', parts[2] ?? ''), parts[3] ?? '')).toBe(true);
    const bobs = await kit.module.queries.getWallet.execute({}, kit.customerCtx(BOB_USER));
    expect(bobs.ok && bobs.value.active).toEqual([]);
    const usedQr = await kit.module.queries.getVoucherQr.execute({ voucherId: second.id }, kit.customerCtx(ALICE_USER));
    expect(!usedQr.ok && usedQr.error.code).toBe('ALREADY_REDEEMED');
    const list = await kit.module.queries.listVouchers.execute({ customerId: ALICE }, kit.ctx({ permissions: ['voucher.redeem'] }));
    expect(list.ok && list.value.items).toHaveLength(2);
  });
});
