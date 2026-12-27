import { InMemoryEventBus } from '@pravah/events';
import { FixedClock, SequentialIdGenerator } from '@pravah/kernel';
import { describeContract } from '@pravah/testing';
import {
  gatewayAccountRepositoryContract,
  paymentEventStoreContract,
  paymentGatewayContract,
  paymentRepositoryContract,
  type GatewayContractSubject,
  type PaymentsAdapterBundle,
} from './__contracts__';
import { HmacSha256WebhookVerifier } from './crypto/hmac-webhook-verifier';
import { MockPaymentGateway } from './gateways/mock-gateway';
import { MockWebhookSimulator } from './gateways/mock-webhooks';
import { StripeGateway } from './gateways/stripe-gateway';
import {
  InMemoryGatewayAccountRepository,
  InMemoryPaymentEventStore,
  InMemoryPaymentRepository,
  InMemoryPaymentsStore,
} from './in-memory';
import { fromUnix } from './razorpay/entities';
import { FakeRazorpayApi } from './razorpay/fake-api';
import { RazorpayGateway } from './razorpay/gateway';

function mockSubject(): GatewayContractSubject {
  const clock = new FixedClock('2026-04-01T09:00:00.000Z');
  const gateway = new MockPaymentGateway(clock);
  const simulator = new MockWebhookSimulator(
    gateway,
    'contract-webhook-secret',
    new HmacSha256WebhookVerifier(),
  );
  return {
    gateway,
    window: {
      from: new Date('2026-04-01T00:00:00.000Z'),
      to: new Date('2026-04-02T00:00:00.000Z'),
    },
    async pay(orderId) {
      const order = gateway.state.orders.get(orderId);
      if (!order) throw new Error(`unknown order ${orderId}`);
      const webhook = await simulator.simulate({
        gatewayOrderId: orderId,
        amount: order.amount,
        notes: order.notes,
        outcome: 'captured',
        method: 'upi',
      });
      if (!webhook.ok) throw new Error(webhook.error.toString());
      const record = [...gateway.state.payments.values()].find(
        (r) => r.payment.gatewayOrderId === orderId,
      );
      if (!record) throw new Error('mock did not record the payment');
      return record.payment.gatewayPaymentId;
    },
  };
}

function razorpaySubject(): GatewayContractSubject {
  const now = 1_775_034_000;
  const api = new FakeRazorpayApi('rzp_test_contract', 'contract_secret', () => now);
  return {
    gateway: new RazorpayGateway({
      keyId: 'rzp_test_contract',
      keySecret: 'contract_secret',
      fetch: api.fetch,
    }),
    window: { from: fromUnix(now - 3_600), to: fromUnix(now + 3_600) },
    pay: (orderId) => Promise.resolve(api.payOrder(orderId)),
  };
}

function stripeSubject(): GatewayContractSubject {
  return {
    gateway: new StripeGateway(),
    window: { from: new Date(0), to: new Date() },
    pay: () => Promise.reject(new Error('the Stripe stub takes no payments')),
  };
}

describeContract(
  'PaymentGateway',
  mockSubject,
  paymentGatewayContract({ supportsLive: true }),
  'mock',
);
describeContract(
  'PaymentGateway',
  razorpaySubject,
  paymentGatewayContract({ supportsLive: true }),
  'razorpay over a fake API',
);
describeContract(
  'PaymentGateway',
  stripeSubject,
  paymentGatewayContract({ supportsLive: false }),
  'stripe stub',
);

function inMemoryBundle(): PaymentsAdapterBundle {
  const clock = new FixedClock('2026-04-01T09:00:00.000Z');
  const bus = new InMemoryEventBus();
  const store = new InMemoryPaymentsStore({
    clock,
    ids: new SequentialIdGenerator(),
    publisher: bus,
  });
  return {
    payments: new InMemoryPaymentRepository(store),
    events: new InMemoryPaymentEventStore(store),
    accounts: new InMemoryGatewayAccountRepository(store),
    clock,
    published: () => bus.published,
  };
}

describeContract('PaymentRepository', inMemoryBundle, paymentRepositoryContract, 'in-memory');
describeContract('PaymentEventStore', inMemoryBundle, paymentEventStoreContract, 'in-memory');
describeContract(
  'GatewayAccountRepository',
  inMemoryBundle,
  gatewayAccountRepositoryContract,
  'in-memory',
);
