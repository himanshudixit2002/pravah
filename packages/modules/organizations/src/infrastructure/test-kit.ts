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
  type BranchId,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type UserContact } from '../domain/invite';
import { Membership } from '../domain/membership';
import { createInMemoryOrganizations, type InMemoryOrganizations } from './factories';

/** Entitlement fake with settable limits; everything allowed until a limit or feature is set. */
export class FakeEntitlementService implements EntitlementService {
  private readonly limits = new Map<LimitKey, { limit: number | null; used: number }>();
  private readonly deniedFeatures = new Set<FeatureKey>();

  setLimit(key: LimitKey, limit: number | null, used = 0): void {
    this.limits.set(key, { limit, used });
  }

  denyFeature(key: FeatureKey): void {
    this.deniedFeatures.add(key);
  }

  can(_organizationId: OrganizationId, feature: FeatureKey): Promise<boolean> {
    return Promise.resolve(!this.deniedFeatures.has(feature));
  }

  limit(_organizationId: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    const entry = this.limits.get(key) ?? { limit: null, used: 0 };
    const remaining = entry.limit === null ? null : Math.max(entry.limit - entry.used, 0);
    return Promise.resolve({ key, limit: entry.limit, used: entry.used, remaining });
  }
}

export interface SeededOrganization {
  readonly organizationId: OrganizationId;
  readonly slug: string;
  readonly ownerUserId: UserId;
  readonly ownerMembershipId: string;
  readonly defaultBranchId: BranchId;
  readonly ownerCtx: ActorContext;
}

export interface OrganizationsTestKit extends InMemoryOrganizations {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly random: SeededRandomnessSource;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly entitlements: FakeEntitlementService;
  /** Attach handlers so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
  /** A signed-in user with no organization in context. */
  userContext(userId: UserId): ActorContext;
  memberContext(
    organizationId: OrganizationId,
    userId: UserId,
    permissions: '*' | readonly string[],
    branchIds?: readonly BranchId[] | null,
  ): ActorContext;
  platformAdminContext(): ActorContext;
  /** Registers a user (with contact details for invites) and returns its id. */
  newUser(contact?: Partial<UserContact>): UserId;
  /** Creates an organization through the real use case and returns the ids a test needs. */
  seedOrganization(slug?: string, ownerUserId?: UserId): Promise<SeededOrganization>;
  /** Inserts an active member holding a system role, bypassing invites. */
  addMember(
    organizationId: OrganizationId,
    roleKey: string,
    userId?: UserId,
    branchIds?: readonly BranchId[] | null,
  ): Membership;
}

/**
 * Deterministic test setup for this module and for modules that depend on it: fixed clock,
 * sequential ids, seeded randomness, in-memory bus and fake entitlements.
 */
export function createOrganizationsTestKit(
  options: { now?: string; seed?: number } = {},
): OrganizationsTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const random = new SeededRandomnessSource(options.seed ?? 42);
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const entitlements = new FakeEntitlementService();
  const base = createInMemoryOrganizations({ clock, ids, random, publisher: bus, entitlements });
  let userCounter = 0;

  const userContext = (userId: UserId): ActorContext =>
    createActorContext({ actorId: userId, clock, logger, correlationId: `test-${userId}` });

  const memberContext: OrganizationsTestKit['memberContext'] = (
    organizationId,
    userId,
    permissions,
    branchIds = null,
  ) =>
    createActorContext({
      organizationId,
      actorId: userId,
      permissions,
      branchIds,
      clock,
      logger,
      correlationId: `test-${userId}`,
    });

  const newUser = (contact: Partial<UserContact> = {}): UserId => {
    userCounter += 1;
    const suffix = userCounter.toString(16).padStart(4, '0');
    const userId = asId<'UserId'>(`00000000-0000-4000-8000-0000ffff${suffix}`) as UserId;
    base.db.registerUser(userId, {
      email: contact.email === undefined ? `user${userCounter}@example.com` : contact.email,
      phone: contact.phone ?? null,
    });
    return userId;
  };

  const addMember: OrganizationsTestKit['addMember'] = (
    organizationId,
    roleKey,
    userId = newUser(),
    branchIds = null,
  ) => {
    const role = base.db.systemRole(roleKey);
    const membership = Membership.rehydrate({
      id: ids.next(),
      organizationId,
      userId,
      roleId: role.id,
      branchIds,
      status: 'active',
      title: null,
      joinedAt: clock.now(),
      version: 1,
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });
    base.db.memberships.set(membership.id, membership.props);
    return membership;
  };

  return {
    ...base,
    clock,
    ids,
    random,
    logger,
    bus,
    entitlements,
    subscribe: (handlers) =>
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger)),
    userContext,
    memberContext,
    platformAdminContext: () =>
      createActorContext({
        actorId: asId<'UserId'>('00000000-0000-4000-8000-0000ffffad01'),
        permissions: '*',
        isPlatformAdmin: true,
        clock,
        logger,
      }),
    newUser,
    async seedOrganization(slug = 'chai-point', ownerUserId = newUser()) {
      const created = await base.module.useCases.createOrganization.execute(
        { displayName: 'Chai Point', slug, categoryKeys: ['food'], stateCode: '27' },
        userContext(ownerUserId),
      );
      if (!created.ok) throw new Error(`seedOrganization failed: ${created.error.toString()}`);
      const organizationId = asId<'OrganizationId'>(created.value.organization.id);
      const membership = [...base.db.memberships.values()].find(
        (m) => m.organizationId === organizationId && m.userId === ownerUserId,
      );
      if (!membership) throw new Error('owner membership missing');
      return {
        organizationId,
        slug,
        ownerUserId,
        ownerMembershipId: membership.id,
        defaultBranchId: asId<'BranchId'>(created.value.defaultBranch.id),
        ownerCtx: memberContext(organizationId, ownerUserId, '*'),
      };
    },
    addMember,
  };
}
