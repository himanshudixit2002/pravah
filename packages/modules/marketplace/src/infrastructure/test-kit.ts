import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyDomainEvent,
  type AnyEventHandler,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SequentialIdGenerator,
  asId,
  createActorContext,
  type ActorContext,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type BusinessProfile, type DirectoryEntry } from '../domain/directory-entry';
import { createInMemoryMarketplace, type InMemoryMarketplace } from './in-memory-factory';

/** Entitlement fake: every feature allowed until denied. */
export class FakeEntitlementService implements EntitlementService {
  private readonly denied = new Set<FeatureKey>();

  deny(feature: FeatureKey): void {
    this.denied.add(feature);
  }

  allow(feature: FeatureKey): void {
    this.denied.delete(feature);
  }

  can(_organizationId: OrganizationId, feature: FeatureKey): Promise<boolean> {
    return Promise.resolve(!this.denied.has(feature));
  }

  limit(_organizationId: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    return Promise.resolve({ key, limit: null, used: 0, remaining: null });
  }
}

/*
 * Ids equal `WELL_KNOWN` in `@pravah/testing`, but this file must not import that package: the kit is
 * public API that runtime code can load, and `@pravah/testing` pulls in Vitest.
 */
export const KIT_ORGANIZATION_A = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const KIT_ORGANIZATION_B = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
export const KIT_OWNER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
export const KIT_CUSTOMER = asId<'UserId'>('dddddddd-0000-4000-8000-000000000001');

export interface MarketplaceTestKit extends InMemoryMarketplace {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly entitlements: FakeEntitlementService;
  /** Events the use cases published, in order (validated against the catalog by the bus). */
  published(): readonly AnyDomainEvent[];
  /** Dispatches published events to the given handlers (default: this module's handlers). */
  subscribe(handlers?: readonly AnyEventHandler[]): void;
  member(
    organizationId: OrganizationId,
    permissions: '*' | readonly string[],
    actorId?: UserId,
  ): ActorContext;
  customer(userId?: UserId): ActorContext;
  anonymous(): ActorContext;
  service(): ActorContext;
  platformAdmin(): ActorContext;
  /** Puts a profile and refreshes its directory row (listed when the profile is active). */
  seedBusiness(profile: BusinessProfile): Promise<DirectoryEntry>;
}

export function createMarketplaceTestKit(options: { now?: string } = {}): MarketplaceTestKit {
  const clock = new FixedClock(options.now ?? '2026-10-26T04:30:00.000Z');
  const ids = new SequentialIdGenerator();
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const entitlements = new FakeEntitlementService();
  const marketplace = createInMemoryMarketplace({ clock, ids, publisher: bus, entitlements });
  const context = (input: Parameters<typeof createActorContext>[0]) =>
    createActorContext({ ...input, correlationId: 'corr-test' });
  return {
    ...marketplace,
    clock,
    ids,
    logger,
    bus,
    entitlements,
    published: () => [...bus.published],
    subscribe(handlers = marketplace.module.handlers) {
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger));
    },
    member: (organizationId, permissions, actorId = KIT_OWNER_A) =>
      context({ organizationId, actorId, permissions, clock, logger }),
    customer: (userId = KIT_CUSTOMER) => context({ actorId: userId, clock, logger }),
    anonymous: () => context({ clock, logger }),
    service: () => context({ permissions: '*', clock, logger }),
    platformAdmin: () =>
      context({
        actorId: asId<'UserId'>('eeeeeeee-0000-4000-8000-000000000001'),
        isPlatformAdmin: true,
        clock,
        logger,
      }),
    async seedBusiness(profile) {
      marketplace.fakes.profiles.put(profile);
      const entry = await marketplace.deps.directory.refresh(profile.organizationId);
      if (!entry.ok || entry.value === null) throw new Error(`could not seed ${profile.slug}`);
      return entry.value;
    },
  };
}
