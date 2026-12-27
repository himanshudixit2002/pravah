import { createInMemoryPlatformAdmin } from '@pravah/platform-admin';
import { InvoiceFingerprint, WebCryptoQrSigner, canonicalQrMessage, encodeQrToken, type InvoiceFacts } from '@pravah/sales';
import { CONTRACT_CART, rewardsRedemptionContract } from '@pravah/sales/testing';
import { Money, Quantity, asId, ok, type OrganizationId } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { type FraudBlocklist, type RiskSignalReporter } from '../../domain/ports';
import { createRewardsTestKit } from '../test-kit';
import { SalesInvoiceFingerprinter, SalesInvoiceLookup, SalesInvoiceQrVerifier, SalesRedemptionAdapter } from './sales';

const ORG = CONTRACT_CART.organizationId;

async function adapterWithSingleUseCoupon(): Promise<SalesRedemptionAdapter> {
  const kit = createRewardsTestKit();
  const ctx = kit.ctx({ organizationId: ORG });
  const campaignId = await kit.activeCampaign(
    {
      rules: {
        v: 1,
        rules: [{ id: 'flat', name: '₹100 off', priority: 1, when: { type: 'invoice_total', gte: '1' }, then: [{ type: 'flat_discount', amount: '10000' }] }],
      },
    },
    ctx,
  );
  const coupon = await kit.module.useCases.createCoupon.execute({ campaignId, code: 'CONTRACT-ONE', type: 'single' }, ctx);
  if (!coupon.ok) throw new Error(coupon.error.code);
  return new SalesRedemptionAdapter(kit.module.useCases, (org) => kit.ctx({ organizationId: org }));
}

describe('SalesRedemptionAdapter passes the sales RewardsRedemptionPort contract', () => {
  rewardsRedemptionContract(async () => ({ port: await adapterWithSingleUseCoupon(), validCode: 'CONTRACT-ONE', cart: CONTRACT_CART }));

  it('maps rewards-only reasons onto the sales vocabulary', async () => {
    const adapter = await adapterWithSingleUseCoupon();
    const quote = await adapter.validateCode('contract-one', CONTRACT_CART);
    if (!quote.ok || !quote.value.valid) throw new Error('setup');
    expect(quote.value.quote).toMatchObject({ code: 'CONTRACT-ONE', kind: 'coupon', treatment: 'discount_allowed' });
    const held = await adapter.applyRedemption(quote.value.quote, { organizationId: ORG, invoiceId: 'bbbbbbbb-0000-4000-8000-000000000009', customerId: null, idempotencyKey: 'k-9' });
    expect(held.ok).toBe(true);
    const busy = await adapter.validateCode('CONTRACT-ONE', CONTRACT_CART);
    expect(busy).toEqual({ ok: true, value: { valid: false, reason: 'ALREADY_REDEEMED' } });
  });
});

function facts(overrides: Partial<InvoiceFacts> = {}): InvoiceFacts {
  return {
    invoiceId: 'd0000000-0000-4000-8000-000000000001',
    organizationId: ORG,
    branchId: null,
    number: 'INV/2026-27/0001',
    status: 'issued',
    customerId: null,
    issuedAt: new Date('2026-04-01T09:00:00.000Z'),
    issueDate: '2026-04-01',
    dueAt: null,
    currency: 'INR',
    grandTotal: Money.of(118_000, 'INR'),
    taxableTotal: Money.of(100_000, 'INR'),
    taxTotal: Money.of(18_000, 'INR'),
    paid: Money.zero('INR'),
    outstanding: Money.of(118_000, 'INR'),
    fingerprint: 'f'.repeat(64),
    sourceType: 'pos',
    sourceId: null,
    appliedRewards: [],
    lines: [
      {
        lineId: 'e0000000-0000-4000-8000-000000000001',
        productId: 'e0000000-0000-4000-8000-0000000000aa',
        variantId: null,
        categoryId: null,
        description: 'Masala chai',
        quantity: Quantity.of(2),
        unitPrice: Money.of(50_000, 'INR'),
        taxable: Money.of(100_000, 'INR'),
        total: Money.of(118_000, 'INR'),
      },
    ],
    ...overrides,
  };
}

describe('sales invoice adapters', () => {
  it('maps issued invoice facts and hides drafts', async () => {
    const stub = {
      findById: (_org: OrganizationId, id: string) => Promise.resolve(ok(id === 'draft' ? facts({ issuedAt: null, number: null, status: 'draft' }) : facts())),
      findByNumber: () => Promise.resolve(ok(facts({ status: 'void' }))),
      findByFingerprint: () => Promise.resolve(ok(null)),
    };
    const lookup = new SalesInvoiceLookup(stub);
    const snapshot = await lookup.byId(ORG, 'any');
    expect(snapshot.ok && snapshot.value).toMatchObject({ number: 'INV/2026-27/0001', voided: false, paymentMethods: [] });
    expect(snapshot.ok && snapshot.value?.lines[0]).toMatchObject({ quantityScaled: 2000n });
    expect(await lookup.byId(ORG, 'draft')).toEqual({ ok: true, value: null });
    const byNumber = await lookup.byNumber(ORG, 'inv-2026-27-0001');
    expect(byNumber.ok && byNumber.value?.voided).toBe(true);
  });

  it('verifies invoice QR tokens with the sales signer and rejects tampering', async () => {
    const signer = new WebCryptoQrSigner('sales-qr-secret-for-the-rewards-integration-test');
    const claims = { organizationId: ORG, invoiceId: 'd0000000-0000-4000-8000-000000000001', grandTotalMinor: 118_000n, issueDate: '2026-04-01' };
    const token = encodeQrToken({ claims, signature: await signer.sign(canonicalQrMessage(claims)) });
    const verifier = new SalesInvoiceQrVerifier(signer);
    expect(await verifier.verify(token)).toEqual({ ok: true, value: { organizationId: ORG, invoiceId: claims.invoiceId } });
    expect(await verifier.verify(`${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`)).toEqual({ ok: true, value: null });
  });

  it('computes exactly the sales fingerprint', async () => {
    const parts = { organizationId: ORG, invoiceNumber: 'INV/2026-27/0001', grandTotal: Money.of(118_000, 'INR'), issuedOn: '2026-04-01' };
    expect(await new SalesInvoiceFingerprinter().fingerprint(parts)).toBe(
      InvoiceFingerprint.compute({ organizationId: ORG, invoiceNumber: 'inv 2026 27 0001', grandTotal: parts.grandTotal, issueDate: '2026-04-01' }),
    );
  });
});

describe('platform-admin ports plug into the anti-fraud ports', () => {
  it('uses BlocklistLookup and RiskSignalSink unchanged', async () => {
    const admin = createInMemoryPlatformAdmin();
    const blocklist: FraudBlocklist = admin.module.ports.blocklistLookup;
    const sink: RiskSignalReporter = admin.module.ports.riskSignalSink;
    expect(await blocklist.match([{ kind: 'device', value: 'unknown-device' }])).toEqual({ ok: true, value: [] });
    const recorded = await sink.record({
      organizationId: asId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      kind: 'claim',
      subjectType: 'claim',
      subjectId: 'c1',
      score: 80,
      source: 'rewards',
      dedupeKey: 'claim:c1',
    });
    expect(recorded.ok).toBe(true);
  });
});
