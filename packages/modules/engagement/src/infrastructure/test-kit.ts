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
  asId,
  createActorContext,
  type ActorContext,
  type CustomerId,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import {
  createInMemoryEngagement,
  type InMemoryEngagement,
  type InMemoryEngagementOptions,
} from './factories';
import { EngagementEventFactory } from './test-events';

/** Entitlements with switchable features; everything allowed until denied. */
export class FakeEngagementEntitlements implements EntitlementService {
  private readonly denied = new Set<FeatureKey>();

  deny(feature: FeatureKey): void {
    this.denied.add(feature);
  }

  can(_organizationId: OrganizationId, feature: FeatureKey): Promise<boolean> {
    return Promise.resolve(!this.denied.has(feature));
  }

  limit(_organizationId: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    return Promise.resolve({ key, limit: null, used: 0, remaining: null });
  }
}

export interface EngagementTestKit extends InMemoryEngagement {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly random: SeededRandomnessSource;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly entitlements: FakeEngagementEntitlements;
  readonly organizationId: OrganizationId;
  /** Owner-like member context (every permission). */
  owner(): ActorContext;
  member(permissions: readonly string[], userId?: UserId): ActorContext;
  /** A signed-in platform user with no organization in context. */
  user(userId: UserId): ActorContext;
  worker(): ActorContext;
  /** Registers a customer of the kit's organization, optionally linked to a user. */
  customer(
    name: string,
    options?: {
      readonly userId?: UserId;
      readonly phone?: string;
      readonly email?: string;
      readonly visits?: number;
    },
  ): CustomerId;
  /** Dispatches published events to the module's handlers, like the event worker. */
  subscribe(handlers?: readonly AnyEventHandler[]): void;
  /** Builders for consumed events (rewards, sales, customers), stamped with the kit's clock. */
  readonly events: EngagementEventFactory;
}

const ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const OWNER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');

/** A deterministic in-memory engagement module with one organization, for tests and demos. */
export function createEngagementTestKit(
  options: Omit<
    InMemoryEngagementOptions,
    'clock' | 'ids' | 'random' | 'publisher' | 'entitlements' | 'logger'
  > & {
    readonly now?: string;
    readonly seed?: number;
  } = {},
): EngagementTestKit {
  const clock = new FixedClock(options.now ?? '2026-11-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const random = new SeededRandomnessSource(options.seed ?? 42);
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const entitlements = new FakeEngagementEntitlements();
  const engagement = createInMemoryEngagement({
    ...options,
    clock,
    ids,
    random,
    publisher: bus,
    entitlements,
    logger,
  });
  engagement.store.registerOrganization(ORG, 'Sharma Sweets');
  let customers = 0;
  const context = (
    actorId: UserId | null,
    organizationId: OrganizationId | null,
    permissions: '*' | readonly string[],
  ) =>
    createActorContext({
      organizationId,
      actorId,
      permissions,
      clock,
      logger,
      correlationId: 'test-correlation',
    });
  return {
    ...engagement,
    clock,
    ids,
    random,
    logger,
    bus,
    entitlements,
    organizationId: ORG,
    owner: () => context(OWNER, ORG, '*'),
    member: (permissions, userId = asId<'UserId'>('aaaaaaaa-0000-4000-8000-0000000000f1')) =>
      context(userId, ORG, permissions),
    user: (userId) => context(userId, null, []),
    worker: () => context(null, null, '*'),
    customer(name, extra = {}) {
      customers += 1;
      const customerId = asId<'CustomerId'>(
        `cccccccc-0000-4000-8000-${customers.toString(16).padStart(12, '0')}`,
      );
      engagement.store.registerCustomer({
        customerId,
        organizationId: ORG,
        displayName: name,
        phone: extra.phone ?? null,
        email: extra.email ?? null,
        userId: extra.userId ?? null,
        visitCount: extra.visits ?? 0,
      });
      return customerId;
    },
    subscribe(handlers = engagement.module.handlers) {
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger));
    },
    events: new EngagementEventFactory(
      new SequentialIdGenerator('eeeeeeee-0000-4000-8000-'),
      ORG,
      () => clock.now(),
    ),
  };
}
