import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyEventHandler,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SeededRandomnessSource,
  SequentialIdGenerator,
  createActorContext,
  type ActorContext,
  type BranchId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type PlaceOrderInput } from '../contracts/place-order';
import {
  FIXTURE_BRANCH,
  FIXTURE_NOW,
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  FIXTURE_OWNER,
  FIXTURE_SHOPPER,
  FIXTURE_STAFF,
  VARIANT_TEA,
  aStorefront,
  catalogItem,
  riceSnapshot,
  serviceSnapshot,
  teaSnapshot,
} from '../domain/testing/fixtures';
import {
  createInMemoryOrdersFulfillment,
  type InMemoryOrdersFulfillment,
} from './in-memory-factory';

export interface ContextOptions {
  readonly organizationId?: OrganizationId | null;
  readonly actorId?: UserId | null;
  readonly permissions?: readonly string[] | '*';
  readonly branchIds?: readonly BranchId[] | null;
}

export interface OrdersTestKit {
  readonly module: InMemoryOrdersFulfillment;
  readonly clock: FixedClock;
  readonly bus: InMemoryEventBus;
  readonly ids: SequentialIdGenerator;
  /** Dispatches published events to these handlers (the module's own by default). */
  subscribe(handlers?: readonly AnyEventHandler[]): void;
  context(options?: ContextOptions): ActorContext;
  /** The owner of organization A (every permission). */
  owner(): ActorContext;
  /** A staff member of organization A with order.view and order.manage. */
  staff(branchIds?: readonly BranchId[] | null): ActorContext;
  /** A signed-in customer (no organization). */
  shopper(userId?: UserId): ActorContext;
  /** A checkout input for organization A (two boxes of tea delivered, cash on delivery). */
  checkout(overrides?: Partial<PlaceOrderInput>): PlaceOrderInput;
}

/**
 * The module on fakes with deterministic time, ids and randomness, two tenants (A with a storefront
 * that sells tea, rice and gift wrapping; B empty), staff and a shopper. Built from runtime packages
 * only, so other modules' tests and demos can use it (no Vitest inside).
 */
export function createOrdersTestKit(options: { readonly now?: Date } = {}): OrdersTestKit {
  const clock = new FixedClock(options.now ?? FIXTURE_NOW);
  const ids = new SequentialIdGenerator('70000000-0000-4000-8000-');
  const bus = new InMemoryEventBus();
  const module = createInMemoryOrdersFulfillment({
    clock,
    ids,
    random: new SeededRandomnessSource(11),
    publisher: bus,
  });
  const store = module.fakes.store;
  store.registerOrganization(FIXTURE_ORG, {
    name: 'Chai Point',
    slug: 'chai-point',
    defaultBranchId: FIXTURE_BRANCH,
  });
  store.registerOrganization(FIXTURE_OTHER_ORG, { name: 'Other Shop', slug: 'other-shop' });
  store.registerMember(FIXTURE_ORG, FIXTURE_OWNER);
  store.registerMember(FIXTURE_ORG, FIXTURE_STAFF);
  module.fakes.storefronts.set(aStorefront());
  for (const snapshot of [teaSnapshot(), riceSnapshot(), serviceSnapshot()]) {
    module.fakes.catalog.put(FIXTURE_ORG, catalogItem(snapshot));
  }
  const logger = new MemoryLogger();
  const context = (o: ContextOptions = {}): ActorContext =>
    createActorContext({
      organizationId: o.organizationId === undefined ? FIXTURE_ORG : o.organizationId,
      actorId: o.actorId === undefined ? FIXTURE_OWNER : o.actorId,
      permissions: o.permissions ?? '*',
      branchIds: o.branchIds ?? null,
      correlationId: 'test-correlation',
      clock,
      logger,
    });
  return {
    module,
    clock,
    bus,
    ids,
    subscribe(handlers = module.handlers) {
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger));
    },
    context,
    owner: () => context(),
    staff: (branchIds = null) =>
      context({ actorId: FIXTURE_STAFF, permissions: ['order.view', 'order.manage'], branchIds }),
    shopper: (userId = FIXTURE_SHOPPER) =>
      context({ organizationId: null, actorId: userId, permissions: [] }),
    checkout: (overrides = {}) => ({
      organizationId: FIXTURE_ORG,
      fulfilment: 'delivery',
      paymentMode: 'pay_on_delivery',
      lines: [
        {
          variantId: VARIANT_TEA,
          quantity: '2',
          expectedUnitPrice: { amount: '10000', currency: 'INR' },
        },
      ],
      deliveryAddress: {
        name: 'Asha Rao',
        phone: '9876543210',
        line1: '12 Marine Drive',
        city: 'Mumbai',
        stateCode: '27',
        pincode: '400001',
      },
      customerName: 'Asha Rao',
      idempotencyKey: `checkout-${ids.next()}`,
      ...overrides,
    }),
  };
}
