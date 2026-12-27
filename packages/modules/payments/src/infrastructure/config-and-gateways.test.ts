import { asId, FixedClock, Money } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { resolvePaymentsConfig } from './config/env';
import { createGatewaySetup } from './gateways/resolver';
import { InMemoryGatewayCredentials } from './in-memory';
import { FakeRazorpayApi } from './razorpay/fake-api';
import { RazorpayGateway } from './razorpay/gateway';
import { type FetchLike } from './razorpay/http';
import { linkedAccountStatus, RazorpayOnboarding } from './razorpay/onboarding';

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const keys = {
  RAZORPAY_KEY_ID: 'rzp_live_k',
  RAZORPAY_KEY_SECRET: 'secret',
  RAZORPAY_WEBHOOK_SECRET: 'whsec',
};

describe('paymentsEnvSchema / resolvePaymentsConfig', () => {
  it('falls back to the mock when keys are missing, with simulation on and IST days', () => {
    const config = resolvePaymentsConfig({ RAZORPAY_KEY_ID: 'rzp_test_only_one' });
    expect(config.ok && config.value).toMatchObject({
      provider: 'mock',
      credentials: { keyId: 'rzp_test_mock', keySecret: '' },
      settings: { simulationEnabled: true, timezoneOffsetMinutes: 330, checkoutName: 'Pravah' },
    });
    const off = resolvePaymentsConfig({ PAYMENTS_SIMULATION: 'false' });
    expect(off.ok && off.value.settings.simulationEnabled).toBe(false);
  });

  it('uses Razorpay when all three keys are set, never simulating, and reads the fee and branding', () => {
    const config = resolvePaymentsConfig({
      ...keys,
      PAYMENTS_PLATFORM_FEE_BP: '150',
      PAYMENTS_THEME_COLOR: '#112233',
      PAYMENTS_SIMULATION: 'true',
    });
    expect(config.ok && config.value).toMatchObject({
      provider: 'razorpay',
      credentials: { keyId: 'rzp_live_k', keySecret: 'secret', webhookSecret: 'whsec' },
      settings: { simulationEnabled: false, platformFeeBasisPoints: 150n, themeColor: '#112233' },
    });
  });

  it('refuses an explicit razorpay without keys and invalid values; stripe needs nothing', () => {
    const missing = resolvePaymentsConfig({ PAYMENTS_PROVIDER: 'razorpay', RAZORPAY_KEY_ID: 'x' });
    expect(!missing.ok && missing.error.code).toBe('VALIDATION_FAILED');
    expect(resolvePaymentsConfig({ PAYMENTS_PLATFORM_FEE_BP: '20000' }).ok).toBe(false);
    expect(resolvePaymentsConfig({ PAYMENTS_PROVIDER: 'paypal' }).ok).toBe(false);
    const stripe = resolvePaymentsConfig({ PAYMENTS_PROVIDER: 'stripe' });
    expect(stripe.ok && stripe.value).toMatchObject({ provider: 'stripe', credentials: null });
  });
});

describe('RazorpayGateway over HTTP', () => {
  it('sends Basic auth and JSON, and maps refusals, outages and odd bodies', async () => {
    const api = new FakeRazorpayApi('rzp_test_k', 'rzp_secret');
    const gateway = new RazorpayGateway({
      keyId: 'rzp_test_k',
      keySecret: 'rzp_secret',
      fetch: api.fetch,
    });
    const display = {
      name: 'Shop',
      description: 'Order',
      prefill: { name: null, email: null, contact: null },
      themeColor: '#4F46E5',
    };
    const order = await gateway.createOrder({
      amount: Money.of(5_000, 'INR'),
      receipt: 'r-1',
      notes: {},
      display,
    });
    expect(order.ok).toBe(true);
    expect(api.requests[0]).toMatchObject({
      method: 'POST',
      path: '/v1/orders',
      body: { amount: 5000, currency: 'INR', receipt: 'r-1' },
    });
    api.failNextWith(503);
    const outage = await gateway.fetchPayment('pay_x');
    expect(!outage.ok && outage.error.code).toBe('PAYMENTS_GATEWAY_UNAVAILABLE');
    const refused = await gateway.createOrder({
      amount: Money.of(50, 'INR'),
      receipt: 'r-2',
      notes: {},
      display,
    });
    expect(!refused.ok && refused.error).toMatchObject({
      code: 'PAYMENTS_GATEWAY_REJECTED',
      details: { status: 400 },
    });
    const wrongKey = new RazorpayGateway({
      keyId: 'rzp_test_k',
      keySecret: 'wrong',
      fetch: api.fetch,
    });
    const denied = await wrongKey.fetchPayment('pay_x');
    expect(!denied.ok && denied.error.details.status).toBe(401);
    const thrower: FetchLike = () => Promise.reject(new Error('socket hang up'));
    const down = await new RazorpayGateway({
      keyId: 'k',
      keySecret: 's',
      fetch: thrower,
    }).fetchPayment('pay_x');
    expect(!down.ok && down.error.code).toBe('PAYMENTS_GATEWAY_UNAVAILABLE');
    const odd: FetchLike = () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ unexpected: true }) });
    const weird = await new RazorpayGateway({
      keyId: 'k',
      keySecret: 's',
      fetch: odd,
    }).fetchPayment('pay_x');
    expect(!weird.ok && weird.error.code).toBe('UNEXPECTED');
  });

  it('onboards a Route linked account as pending until Razorpay activates it', async () => {
    const api = new FakeRazorpayApi('rzp_test_k', 'rzp_secret');
    const onboarding = new RazorpayOnboarding({
      keyId: 'rzp_test_k',
      keySecret: 'rzp_secret',
      fetch: api.fetch,
    });
    const created = await onboarding.createLinkedAccount({
      organizationId: ORG,
      legalName: 'Chai Point',
      email: 'owner@chaipoint.example',
      phone: '+919876543210',
      businessType: 'proprietorship',
      bankAccount: {
        accountNumber: '123456789012',
        ifsc: 'HDFC0001234',
        beneficiaryName: 'Chai Point',
      },
    });
    expect(created.ok && created.value.status).toBe('pending');
    if (!created.ok) return;
    api.activateAccount(created.value.linkedAccountId);
    const status = await onboarding.status(created.value.linkedAccountId);
    expect(status.ok && status.value.status).toBe('active');
    expect([
      linkedAccountStatus('rejected'),
      linkedAccountStatus('suspended'),
      linkedAccountStatus('under_review'),
    ]).toEqual(['rejected', 'rejected', 'pending']);
  });
});

describe('gateway resolver', () => {
  it('uses the platform account for Route and its own keys for a connected organization', async () => {
    const api = new FakeRazorpayApi('rzp_live_platform', 'platform_secret');
    const credentials = new InMemoryGatewayCredentials({
      keyId: 'rzp_live_platform',
      keySecret: 'platform_secret',
      webhookSecret: 'platform_whsec',
    });
    const setup = createGatewaySetup({
      provider: 'razorpay',
      credentials,
      clock: new FixedClock(),
      fetch: api.fetch,
    });
    expect(setup.mock).toBeNull();
    const platform = setup.resolver.platform();
    const route = await setup.resolver.forAccount(null);
    expect(route.ok && route.value).toBe(platform);
    const account = {
      organizationId: ORG,
      provider: 'razorpay' as const,
      mode: 'connected' as const,
      status: 'active' as const,
      linkedAccountId: null,
      credentialsRef: `payments/${ORG}/gateway`,
      bankDetailsMasked: null,
      upiVpa: null,
      payeeName: null,
      rejectionReason: null,
      activatedAt: new Date(),
      version: 1,
      updatedAt: new Date(),
    };
    const missing = await setup.resolver.forAccount(account);
    expect(!missing.ok && missing.error.code).toBe('PAYMENTS_CREDENTIALS_MISSING');
    await credentials.saveForOrganization(ORG, {
      keyId: 'rzp_live_shop',
      keySecret: 'shop_secret',
      webhookSecret: 'shop_whsec',
    });
    const connected = await setup.resolver.forAccount(account);
    expect(connected.ok && connected.value).not.toBe(platform);
    expect(await setup.resolver.webhookSecret(null)).toEqual({ ok: true, value: 'platform_whsec' });
    expect(await setup.resolver.webhookSecret(ORG)).toEqual({ ok: true, value: 'shop_whsec' });
    expect(() =>
      createGatewaySetup({
        provider: 'razorpay',
        credentials: new InMemoryGatewayCredentials(null),
        clock: new FixedClock(),
      }),
    ).toThrow();
  });

  it('reports a missing platform secret for Stripe', async () => {
    const setup = createGatewaySetup({
      provider: 'stripe',
      credentials: new InMemoryGatewayCredentials(null),
      clock: new FixedClock(),
    });
    const secret = await setup.resolver.webhookSecret(null);
    expect(!secret.ok && secret.error.code).toBe('PAYMENTS_GATEWAY_NOT_CONFIGURED');
    expect(setup.resolver.parser().parse('{}', { eventId: null }).ok).toBe(false);
    const onboarding = await setup.onboarding.createLinkedAccount({
      organizationId: ORG,
      legalName: 'x',
      email: 'x@example.com',
      phone: '+919876543210',
      businessType: 'x',
      bankAccount: { accountNumber: '123456789012', ifsc: 'HDFC0001234', beneficiaryName: 'X' },
    });
    expect(!onboarding.ok && onboarding.error.code).toBe('PAYMENTS_GATEWAY_NOT_CONFIGURED');
  });
});
