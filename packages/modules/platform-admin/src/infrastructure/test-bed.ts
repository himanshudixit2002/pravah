import { InMemoryEventBus } from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SeededRandomnessSource,
  SequentialIdGenerator,
  createActorContext,
  type ActorContext,
  type ActorContextInput,
  type UserId,
} from '@pravah/kernel';
import { type ModerationActionHandler } from '../domain/moderation-registry';
import { createInMemoryPlatformAdmin, type InMemoryPlatformAdmin } from './in-memory-factory';

export interface PlatformAdminTestBed extends InMemoryPlatformAdmin {
  readonly clock: FixedClock;
  readonly bus: InMemoryEventBus;
  readonly logger: MemoryLogger;
  /** A platform admin seeded in the store. */
  readonly adminId: UserId;
  /** The seeded admin's context (`isPlatformAdmin`). */
  adminCtx(overrides?: Partial<ActorContextInput>): ActorContext;
  /** A signed-in user without admin rights. */
  userCtx(userId: UserId, overrides?: Partial<ActorContextInput>): ActorContext;
  /** The service role: every permission, no actor. */
  serviceCtx(): ActorContext;
}

/**
 * Deterministic wiring for tests (this module's and other modules'): fixed clock, sequential ids,
 * seeded randomness, an inspectable event bus and logger, and one platform admin.
 */
export function createPlatformAdminTestBed(
  options: {
    readonly now?: string;
    readonly seed?: number;
    readonly moderationHandlers?: readonly ModerationActionHandler[];
  } = {},
): PlatformAdminTestBed {
  const clock = new FixedClock(options.now ?? '2026-06-01T09:00:00.000Z');
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const admin = createInMemoryPlatformAdmin({
    clock,
    ids: new SequentialIdGenerator(),
    random: new SeededRandomnessSource(options.seed ?? 42),
    logger,
    publisher: bus,
    moderationHandlers: options.moderationHandlers,
  });
  const adminId = admin.kit.admin();
  const context = (input: Partial<ActorContextInput>): ActorContext =>
    createActorContext({ correlationId: 'corr-test', ...input, clock, logger });
  return {
    ...admin,
    clock,
    bus,
    logger,
    adminId,
    adminCtx: (overrides = {}) =>
      context({ actorId: adminId, isPlatformAdmin: true, ...overrides }),
    userCtx: (userId, overrides = {}) => context({ actorId: userId, ...overrides }),
    serviceCtx: () => context({ permissions: '*' }),
  };
}
