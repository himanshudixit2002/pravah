import { InMemoryEventBus, type EventEnvelope } from '@pravah/events';
import {
  asId,
  createActorContext,
  FixedClock,
  MemoryLogger,
  Money,
  SequentialIdGenerator,
  type ActorContext,
  type EntitlementService,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type PaymentsConfig } from '../application/deps';
import { type PayableBillingInvoice, type PayableInvoice } from '../domain/ports';
import { createInMemoryPayments, type InMemoryPayments } from './factories';
import { type GatewaySetup } from './gateways/resolver';

/**
 * Deterministic wiring for the use-case tests (not exported from the package): fixed clock,
 * sequential ids, an in-memory bus that records published events, and ready-made actors.
 */
export const ORG_A = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const ORG_B = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
export const OWNER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
export const CASHIER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000002');
export const VIEWER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000003');
export const SHOPPER = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000aa');
export const STRANGER = asId<'UserId'>('cccccccc-0000-4000-8000-0000000000bb');
export const CUSTOMER_A = asId<'CustomerId'>('cccccccc-0000-4000-8000-000000000001');
export const INVOICE_A = asId<'InvoiceId'>('dddddddd-0000-4000-8000-000000000001');
export const BILLING_INVOICE_A = asId<'BillingInvoiceId'>('dddddddd-0000-4000-8000-0000000000b1');
export const BILLING_SUBSCRIPTION_A = asId<'SubscriptionId'>(
  'dddddddd-0000-4000-8000-0000000000c1',
);

export interface PaymentsHarness {
  readonly module: InMemoryPayments;
  readonly clock: FixedClock;
  readonly bus: InMemoryEventBus;
  readonly logger: MemoryLogger;
  readonly owner: ActorContext;
  readonly cashier: ActorContext;
  readonly viewer: ActorContext;
  readonly shopper: ActorContext;
  readonly stranger: ActorContext;
  readonly service: ActorContext;
  readonly admin: ActorContext;
  /** Published events by name, payloads only. */
  published(name: string): unknown[];
  /** Route collections active for the organization (mock onboarding approves at once). */
  activateCollections(organizationId?: OrganizationId, upiVpa?: string | null): Promise<void>;
  addInvoice(overrides?: Partial<PayableInvoice>, ownerUserId?: UserId | null): PayableInvoice;
  addBillingInvoice(overrides?: Partial<PayableBillingInvoice>): PayableBillingInvoice;
}

export function inr(minor: number | bigint): Money {
  return Money.of(minor, 'INR');
}

export function createPaymentsHarness(
  options: {
    readonly config?: Partial<PaymentsConfig>;
    readonly entitlements?: EntitlementService;
    readonly gatewaySetup?: GatewaySetup;
    readonly provider?: 'mock' | 'stripe';
  } = {},
): PaymentsHarness {
  const clock = new FixedClock('2026-04-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const logger = new MemoryLogger();
  const module = createInMemoryPayments({
    clock,
    ids,
    publisher: bus,
    ...(options.provider === undefined ? {} : { provider: options.provider }),
    ...(options.config === undefined ? {} : { config: options.config }),
    ...(options.entitlements === undefined ? {} : { entitlements: options.entitlements }),
    ...(options.gatewaySetup === undefined ? {} : { gatewaySetup: options.gatewaySetup }),
  });
  const member = (
    actorId: UserId,
    permissions: readonly string[] | '*',
    organizationId: OrganizationId = ORG_A,
  ) =>
    createActorContext({
      organizationId,
      actorId,
      permissions,
      correlationId: `corr-${actorId.slice(-2)}`,
      clock,
      logger,
    });
  const harness: PaymentsHarness = {
    module,
    clock,
    bus,
    logger,
    owner: member(OWNER_A, '*'),
    cashier: member(CASHIER_A, ['payment.record', 'invoice.view', 'invoice.create']),
    viewer: member(VIEWER_A, ['invoice.view']),
    shopper: createActorContext({ actorId: SHOPPER, clock, logger, correlationId: 'corr-shopper' }),
    stranger: createActorContext({
      actorId: STRANGER,
      clock,
      logger,
      correlationId: 'corr-stranger',
    }),
    service: createActorContext({ permissions: '*', clock, logger, correlationId: 'corr-service' }),
    admin: createActorContext({
      actorId: asId('eeeeeeee-0000-4000-8000-0000000000ad'),
      isPlatformAdmin: true,
      clock,
      logger,
    }),
    published(name) {
      return bus.published.filter((e: EventEnvelope) => e.name === name).map((e) => e.payload);
    },
    async activateCollections(organizationId = ORG_A, upiVpa = 'chaipoint@okicici') {
      const ctx = organizationId === ORG_A ? harness.owner : member(OWNER_A, '*', organizationId);
      const result = await module.useCases.setupCollections.execute(
        {
          mode: 'route',
          organizationId,
          legalName: 'Chai Point Pvt Ltd',
          email: 'owner@chaipoint.example',
          phone: '+919876543210',
          businessType: 'private_limited',
          bankAccount: {
            accountNumber: '123456789012',
            ifsc: 'HDFC0001234',
            beneficiaryName: 'Chai Point',
          },
          upiVpa,
          payeeName: 'Chai Point',
        },
        ctx,
      );
      if (!result.ok) throw new Error(result.error.toString());
    },
    addInvoice(overrides = {}, ownerUserId = SHOPPER) {
      const invoice: PayableInvoice = {
        organizationId: ORG_A,
        invoiceId: INVOICE_A,
        invoiceNumber: 'INV/2026-27/0042',
        customerId: CUSTOMER_A,
        customerName: 'Ravi Kumar',
        customerPhone: '+919812345678',
        customerEmail: 'ravi@example.com',
        payable: true,
        outstanding: inr(118_000),
        ...overrides,
      };
      module.fakes.invoices.set(invoice, ownerUserId);
      return invoice;
    },
    addBillingInvoice(overrides = {}) {
      const invoice: PayableBillingInvoice = {
        id: BILLING_INVOICE_A,
        organizationId: ORG_A,
        subscriptionId: BILLING_SUBSCRIPTION_A,
        number: 'PRV/2026-27/0001',
        status: 'due',
        total: inr(117_882),
        ...overrides,
      };
      module.fakes.billingInvoices.set(invoice);
      return invoice;
    },
  };
  return harness;
}
