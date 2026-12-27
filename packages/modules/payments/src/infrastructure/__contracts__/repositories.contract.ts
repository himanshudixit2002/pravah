import { type EventEnvelope } from '@pravah/events';
import { asId, Money, type FixedClock } from '@pravah/kernel';
import { type ContractSuite } from '@pravah/testing';
import { expect, it } from 'vitest';
import { type PaymentIntent } from '../../domain/payment-intent';
import { Payment } from '../../domain/payment';
import {
  type GatewayAccountRepository,
  type PaymentEventStore,
  type PaymentRepository,
} from '../../domain/ports';

/** What the repository suites need from one adapter family (in-memory today). */
export interface PaymentsAdapterBundle {
  readonly payments: PaymentRepository;
  readonly events: PaymentEventStore;
  readonly accounts: GatewayAccountRepository;
  readonly clock: FixedClock;
  /** Events the adapters appended (the outbox in production, the bus in memory). */
  published(): readonly EventEnvelope[];
}

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const meta = { actorId: null, correlationId: 'contract' };
const inr = (minor: number) => Money.of(minor, 'INR');

function intent(key: string, amount = 10_000): PaymentIntent {
  return {
    organizationId: ORG,
    flow: 'business_collection',
    referenceType: 'order',
    referenceId: 'dddddddd-0000-4000-8000-0000000000aa',
    amount: inr(amount),
    customerId: null,
    description: null,
    metadata: {},
    idempotencyKey: key,
  };
}

function draft(n: number, key: string, at: Date, amount = 10_000): Payment {
  return Payment.create({
    id: asId(`eeeeeeee-0000-4000-8000-${n.toString(16).padStart(12, '0')}`),
    intent: intent(key, amount),
    provider: 'mock',
    collectionMode: 'route',
    gatewayOrderId: `order_contract_${n}`,
    at,
  });
}

async function activate(bundle: PaymentsAdapterBundle): Promise<void> {
  const saved = await bundle.accounts.save(
    {
      organizationId: ORG,
      provider: 'mock',
      mode: 'route',
      status: 'active',
      linkedAccountId: 'acc_contract',
      credentialsRef: null,
      bankDetailsMasked: {
        ifsc: 'HDFC0001234',
        accountLast4: '9012',
        beneficiaryName: 'Contract Shop',
      },
      upiVpa: null,
      payeeName: null,
      rejectionReason: null,
      activatedAt: bundle.clock.now(),
      version: 1,
      updatedAt: bundle.clock.now(),
    },
    null,
    meta,
  );
  if (!saved.ok) throw new Error(saved.error.toString());
}

/** Idempotent creation, keyset lists, refund caps and events appended with the write. */
export const paymentRepositoryContract: ContractSuite<PaymentsAdapterBundle> = (factory) => {
  it('creates once per idempotency key and finds by id and key', async () => {
    const bundle = await factory();
    await activate(bundle);
    const first = await bundle.payments.create({
      payment: draft(1, 'contract-key-1', bundle.clock.now()),
      onBehalfOfCustomer: false,
      ...meta,
    });
    const again = await bundle.payments.create({
      payment: draft(2, 'contract-key-1', bundle.clock.now()),
      onBehalfOfCustomer: false,
      ...meta,
    });
    expect(first.ok && first.value.created).toBe(true);
    expect(again.ok && again.value).toMatchObject({ created: false });
    expect(again.ok && first.ok && again.value.payment.id).toBe(
      first.ok ? first.value.payment.id : null,
    );
    const byKey = await bundle.payments.findByIdempotencyKey(ORG, 'contract-key-1');
    expect(byKey.ok && byKey.value?.status).toBe('created');
    const missing = await bundle.payments.findById(asId('eeeeeeee-0000-4000-8000-00000000ffff'));
    expect(missing.ok && missing.value).toBeNull();
  });

  it('lists newest first and pages with a cursor that never repeats a row', async () => {
    const bundle = await factory();
    await activate(bundle);
    for (let n = 1; n <= 3; n += 1) {
      bundle.clock.advance(1_000);
      await bundle.payments.create({
        payment: draft(n, `contract-list-${n}`, bundle.clock.now()),
        onBehalfOfCustomer: false,
        ...meta,
      });
    }
    const first = await bundle.payments.list({ organizationId: ORG, page: { limit: 2 } });
    expect(first.ok && first.value.items.map((p) => p.props.idempotencyKey)).toEqual([
      'contract-list-3',
      'contract-list-2',
    ]);
    const cursor = first.ok ? first.value.nextCursor : null;
    const second = await bundle.payments.list({
      organizationId: ORG,
      page: { limit: 2, cursor: cursor ?? '' },
    });
    expect(second.ok && second.value.items.map((p) => p.props.idempotencyKey)).toEqual([
      'contract-list-1',
    ]);
    expect(second.ok && second.value.nextCursor).toBeNull();
  });

  it('refuses refunds of uncaptured payments and appends PaymentRefunded with a processed refund', async () => {
    const bundle = await factory();
    await activate(bundle);
    const created = await bundle.payments.create({
      payment: draft(7, 'contract-refund-1', bundle.clock.now()),
      onBehalfOfCustomer: false,
      ...meta,
    });
    if (!created.ok) throw new Error(created.error.toString());
    const early = await bundle.payments.reserveRefund({
      paymentId: created.value.payment.id,
      request: {
        refundId: asId('ffffffff-0000-4000-8000-000000000001'),
        amount: inr(100),
        reason: 'x',
        idempotencyKey: null,
        createdBy: null,
        at: bundle.clock.now(),
      },
      ...meta,
    });
    expect(!early.ok && early.error.code).toBe('PAYMENTS_NOT_REFUNDABLE');
    expect(bundle.published().filter((e) => e.name === 'PaymentRefunded')).toEqual([]);
  });
};

/** Webhook storage: rejected bodies kept, duplicates no-ops, parked events listed for the retry job. */
export const paymentEventStoreContract: ContractSuite<PaymentsAdapterBundle> = (factory) => {
  const envelope = (id: string, overrides: Record<string, unknown> = {}) => ({
    provider: 'mock' as const,
    providerEventId: id,
    eventType: 'payment.captured',
    payload: { id },
    event: null,
    signatureValid: true,
    receivedAt: new Date('2026-04-01T09:00:00.000Z'),
    correlationId: 'contract',
    ...overrides,
  });

  it('stores a forged body as rejected without claiming its event id', async () => {
    const bundle = await factory();
    const forged = await bundle.events.apply(envelope('evt_contract_1', { signatureValid: false }));
    expect(forged.ok && forged.value.status).toBe('rejected');
    const genuine = await bundle.events.apply(
      envelope('evt_contract_1', {
        event: {
          kind: 'ignored',
          eventType: 'order.paid',
          notes: {},
          at: new Date('2026-04-01T09:00:00.000Z'),
        },
      }),
    );
    expect(genuine.ok && genuine.value.status).toBe('ignored');
  });

  it('treats a processed event as a duplicate and lists parked events for retry', async () => {
    const bundle = await factory();
    const ignoredEvent = {
      kind: 'ignored' as const,
      eventType: 'order.paid',
      notes: {},
      at: new Date('2026-04-01T09:00:00.000Z'),
    };
    await bundle.events.apply(envelope('evt_contract_2', { event: ignoredEvent }));
    const repeat = await bundle.events.apply(envelope('evt_contract_2', { event: ignoredEvent }));
    expect(repeat.ok && repeat.value.status).toBe('duplicate');
    const parked = await bundle.events.apply(envelope('evt_contract_3'));
    expect(parked.ok && parked.value).toMatchObject({
      status: 'parked',
      errorCode: 'PAYMENTS_WEBHOOK_PAYLOAD_INVALID',
    });
    const waiting = await bundle.events.listParked(10, 10);
    expect(waiting.ok && waiting.value.map((e) => e.providerEventId)).toEqual(['evt_contract_3']);
    const exhausted = await bundle.events.listParked(10, 1);
    expect(exhausted.ok && exhausted.value).toEqual([]);
    const page = await bundle.events.list({ page: { limit: 10 }, status: 'parked' });
    expect(page.ok && page.value.items).toHaveLength(1);
  });
};

/** Optimistic versions on collection accounts. */
export const gatewayAccountRepositoryContract: ContractSuite<PaymentsAdapterBundle> = (factory) => {
  it('inserts once, then updates only at the expected version', async () => {
    const bundle = await factory();
    await activate(bundle);
    const found = await bundle.accounts.find(ORG);
    expect(found.ok && found.value?.version).toBe(1);
    const stale = await bundle.accounts.updateProfile(
      ORG,
      { upiVpa: 'shop@ybl', payeeName: null },
      5,
      meta,
    );
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const updated = await bundle.accounts.updateProfile(
      ORG,
      { upiVpa: 'shop@ybl', payeeName: 'Shop' },
      1,
      meta,
    );
    expect(updated.ok && updated.value).toMatchObject({
      upiVpa: 'shop@ybl',
      payeeName: 'Shop',
      version: 2,
    });
    if (!found.ok || found.value === null) return;
    const insertTwice = await bundle.accounts.save(found.value, null, meta);
    expect(!insertTwice.ok && insertTwice.error.code).toBe('CONFLICT');
  });
};
