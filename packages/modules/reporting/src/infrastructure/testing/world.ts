import {
  EventDispatcher,
  InMemoryProcessedEventStore,
  type AnyDomainEvent,
  type DispatchReport,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SequentialIdGenerator,
  asId,
  createActorContext,
  type ActorContext,
  type BranchId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import {
  createInMemoryReporting,
  type InMemoryReporting,
  type InMemoryReportingOptions,
} from '../factories';
import { TestEvents, testUuid } from './events';

export const WORLD_ORG = asId<'OrganizationId'>('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
export const OTHER_ORG = asId<'OrganizationId'>('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
export const OWNER = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001');
export const BRANCH_1 = asId<'BranchId'>(testUuid('b0', 1));
export const BRANCH_2 = asId<'BranchId'>(testUuid('b0', 2));

export interface ContextOptions {
  readonly organizationId?: OrganizationId | null;
  readonly actorId?: UserId | null;
  readonly permissions?: readonly string[] | '*';
  readonly branchIds?: readonly BranchId[] | null;
  readonly isPlatformAdmin?: boolean;
}

export interface TestWorld extends InMemoryReporting {
  readonly clock: FixedClock;
  readonly logger: MemoryLogger;
  readonly events: TestEvents;
  /** Events of a second organization, for isolation checks. */
  readonly otherEvents: TestEvents;
  /** Dispatches through the module's handlers with `processed_events`-style dedupe. */
  deliver(...events: readonly AnyDomainEvent[]): Promise<DispatchReport[]>;
  /** Delivers again with a forgotten `processed_events` (a crash after the store applied). */
  redeliver(...events: readonly AnyDomainEvent[]): Promise<DispatchReport[]>;
  ctx(options?: ContextOptions): ActorContext;
  /** The job context: every permission, no signed-in user. */
  service(): ActorContext;
}

/** The module on in-memory adapters at 12:00 IST on 26 October 2026, with deterministic ids. */
export function createTestWorld(
  options: Partial<InMemoryReportingOptions> & { now?: string } = {},
): TestWorld {
  const clock = new FixedClock(options.now ?? '2026-10-26T06:30:00.000Z');
  const logger = new MemoryLogger();
  const reporting = createInMemoryReporting({
    ...options,
    clock,
    ids: new SequentialIdGenerator(),
  });
  const processed = new InMemoryProcessedEventStore();
  const dispatcher = new EventDispatcher(reporting.module.handlers, processed, logger);
  const dispatchAll = async (target: EventDispatcher, events: readonly AnyDomainEvent[]) => {
    const reports: DispatchReport[] = [];
    for (const event of events) reports.push(await target.dispatch(event));
    return reports;
  };
  return {
    ...reporting,
    clock,
    logger,
    events: new TestEvents(WORLD_ORG),
    otherEvents: new TestEvents(OTHER_ORG),
    deliver: (...events) => dispatchAll(dispatcher, events),
    redeliver: (...events) =>
      dispatchAll(
        new EventDispatcher(reporting.module.handlers, new InMemoryProcessedEventStore(), logger),
        events,
      ),
    ctx: (o = {}) =>
      createActorContext({
        organizationId: o.organizationId === undefined ? WORLD_ORG : o.organizationId,
        actorId: o.actorId === undefined ? OWNER : o.actorId,
        permissions: o.permissions ?? '*',
        branchIds: o.branchIds ?? null,
        isPlatformAdmin: o.isPlatformAdmin ?? false,
        clock,
        logger,
      }),
    service: () =>
      createActorContext({ organizationId: null, actorId: null, permissions: '*', clock, logger }),
  };
}

/** Every outcome handled (or skipped as a duplicate): no handler failed. */
export function allSucceeded(reports: readonly DispatchReport[]): boolean {
  return reports.every((report) => report.allSucceeded);
}
