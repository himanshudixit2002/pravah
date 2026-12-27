import { type EntitlementService } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createPaymentsHarness, ORG_A } from '../infrastructure/test-kit';

const connected = {
  mode: 'connected',
  organizationId: ORG_A,
  keyId: 'rzp_live_business',
  keySecret: 'business-secret-value',
  webhookSecret: 'business-webhook-secret',
} as const;

const noPro: EntitlementService = {
  can: (_org, feature) => Promise.resolve(feature !== 'api_access'),
  limit: (_org, key) => Promise.resolve({ key, limit: null, used: 0, remaining: null }),
};

describe('SetupCollections', () => {
  it('onboards a Route linked account (mock approves) and keeps only masked bank details', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    const status = await h.module.queries.getCollectionsStatus.execute(
      { organizationId: ORG_A },
      h.cashier,
    );
    expect(status.ok && status.value).toMatchObject({
      mode: 'route',
      status: 'active',
      linkedAccountId: 'acc_mock_000001',
      connected: false,
      bankDetails: { ifsc: 'HDFC0001234', accountLast4: '9012', beneficiaryName: 'Chai Point' },
      upiVpa: 'chaipoint@okicici',
      version: 1,
    });
    expect(JSON.stringify(status)).not.toContain('123456789012');
  });

  it('connects a Pro business own keys through the credentials store, never exposing them', async () => {
    const h = createPaymentsHarness();
    const result = await h.module.useCases.setupCollections.execute(connected, h.owner);
    expect(result.ok && result.value).toMatchObject({
      mode: 'connected',
      status: 'active',
      connected: true,
    });
    expect(JSON.stringify(result)).not.toContain('business-secret-value');
    const keys = await h.module.fakes.credentials.forOrganization(ORG_A);
    expect(keys.ok && keys.value?.webhookSecret).toBe('business-webhook-secret');
    const denied = await createPaymentsHarness({
      entitlements: noPro,
    }).module.useCases.setupCollections.execute(connected, createPaymentsHarness().owner);
    expect(!denied.ok && denied.error.code).toBe('FEATURE_NOT_IN_PLAN');
  });

  it('needs billing.manage and valid bank details', async () => {
    const h = createPaymentsHarness();
    const cashier = await h.module.useCases.setupCollections.execute(connected, h.cashier);
    expect(!cashier.ok && cashier.error.code).toBe('FORBIDDEN');
    const bad = await h.module.useCases.setupCollections.execute(
      {
        mode: 'route',
        organizationId: ORG_A,
        legalName: 'Chai Point',
        email: 'owner@chaipoint.example',
        phone: '+919876543210',
        businessType: 'proprietorship',
        bankAccount: {
          accountNumber: '123456789012',
          ifsc: 'HDFC1001234',
          beneficiaryName: 'Chai Point',
        },
      },
      h.owner,
    );
    expect(!bad.ok && bad.error.code).toBe('PAYMENTS_BANK_DETAILS_INVALID');
  });
});

describe('UpdateCollectionProfile and BuildUpiQr', () => {
  it('changes the UPI id with an optimistic version and builds the UPI intent from it', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections();
    const updated = await h.module.useCases.updateCollectionProfile.execute(
      { organizationId: ORG_A, expectedVersion: 1, upiVpa: 'Shop.Pune@YBL' },
      h.owner,
    );
    expect(updated.ok && updated.value).toMatchObject({
      upiVpa: 'shop.pune@ybl',
      payeeName: 'Chai Point',
      version: 2,
    });
    const stale = await h.module.useCases.updateCollectionProfile.execute(
      { organizationId: ORG_A, expectedVersion: 1, upiVpa: null },
      h.owner,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const qr = await h.module.useCases.buildUpiQr.execute(
      {
        organizationId: ORG_A,
        amount: { amount: '25050', currency: 'INR' },
        reference: 'INV/2026-27/0042',
      },
      h.viewer,
    );
    expect(qr.ok && qr.value).toEqual({
      intent:
        'upi://pay?pa=shop.pune%40ybl&pn=Chai%20Point&am=250.50&cu=INR&tr=INV%2F2026-27%2F0042',
      payeeVpa: 'shop.pune@ybl',
      payeeName: 'Chai Point',
      amount: { amount: '25050', currency: 'INR' },
    });
  });

  it('explains when no UPI id is set and refuses invalid ones', async () => {
    const h = createPaymentsHarness();
    await h.activateCollections(ORG_A, null);
    const missing = await h.module.useCases.buildUpiQr.execute(
      { organizationId: ORG_A },
      h.cashier,
    );
    expect(!missing.ok && missing.error.code).toBe('PAYMENTS_UPI_VPA_MISSING');
    const invalid = await h.module.useCases.updateCollectionProfile.execute(
      { organizationId: ORG_A, expectedVersion: 1, upiVpa: 'not-a-vpa' },
      h.owner,
    );
    expect(!invalid.ok && invalid.error.code).toBe('PAYMENTS_UPI_VPA_INVALID');
    const none = await createPaymentsHarness().module.queries.getCollectionsStatus.execute(
      { organizationId: ORG_A },
      h.owner,
    );
    expect(none.ok && none.value).toBeNull();
  });
});
