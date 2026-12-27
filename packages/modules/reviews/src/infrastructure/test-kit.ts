import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyEventHandler,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SequentialIdGenerator,
  asId,
  createActorContext,
  type ActorContext,
  type CustomerId,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { type OwnReviewDto } from '../contracts/dtos';
import { type PostReviewInput } from '../contracts/inputs';
import { DAY_MS } from '../domain/types';
import {
  createInMemoryReviews,
  type InMemoryReviews,
  type InMemoryReviewsOptions,
} from './factories';

export interface SeededBusiness {
  readonly organizationId: OrganizationId;
  readonly ownerId: UserId;
  /** The owner in the business's context (wildcard permissions). */
  readonly ownerCtx: ActorContext;
}

export interface SeedInvoiceInput {
  readonly organizationId: OrganizationId;
  /** The reviewer whose linked customer record the invoice belongs to (`null`: someone else's). */
  readonly reviewerId: UserId | null;
  readonly status?: string;
  readonly isProforma?: boolean;
  readonly issuedDaysAgo?: number | null;
  readonly productIds?: readonly string[];
}

export interface ReviewsTestKit extends InMemoryReviews {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  /** Attach handlers so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
  anonymousContext(): ActorContext;
  /** A signed-in user acting as a customer (no organization in context). */
  customerContext(userId: UserId): ActorContext;
  memberContext(
    organizationId: OrganizationId,
    userId: UserId,
    permissions: '*' | readonly string[],
  ): ActorContext;
  /** Registers a platform user with a display name (masked on reviews) and returns the id. */
  newReviewer(displayName?: string): UserId;
  /** An active business with its owner as a member. */
  seedBusiness(options?: { active?: boolean }): SeededBusiness;
  seedProduct(organizationId: OrganizationId, options?: { active?: boolean }): string;
  /** Records a customer at the business, linked to `userId` (`null`: not linked), and returns its id. */
  linkCustomer(organizationId: OrganizationId, userId: UserId | null): CustomerId;
  /** Records an invoice; with a reviewer it belongs to their (linked) customer record. */
  seedInvoice(input: SeedInvoiceInput): string;
  /** A finished public photo uploaded by `ownerId`. */
  seedPhoto(
    ownerId: UserId,
    options?: { visibility?: 'public' | 'private'; ready?: boolean },
  ): string;
  /** Posts through the real use case and throws on failure (fixture setup). */
  post(userId: UserId, input: PostReviewInput): Promise<OwnReviewDto>;
}

/**
 * Deterministic setup for this module's tests and for modules that depend on it: fixed clock,
 * sequential ids, in-memory bus and seeding helpers for the facts reviews reads from catalog,
 * customers, sales and files.
 */
export function createReviewsTestKit(
  options: { now?: string } & Pick<
    InMemoryReviewsOptions,
    'invoices' | 'customerLinks' | 'reporter'
  > = {},
): ReviewsTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const base = createInMemoryReviews({ ...options, clock, ids, publisher: bus });
  let counter = 0;
  const nextId = (prefix: string): string => {
    counter += 1;
    return `${prefix}-0000-4000-8000-${counter.toString(16).padStart(12, '0')}`;
  };

  const customerContext = (userId: UserId): ActorContext =>
    createActorContext({ actorId: userId, clock, logger, correlationId: `test-${userId}` });
  const memberContext: ReviewsTestKit['memberContext'] = (organizationId, userId, permissions) =>
    createActorContext({
      organizationId,
      actorId: userId,
      permissions,
      clock,
      logger,
      correlationId: `test-${userId}`,
    });
  const newReviewer = (displayName = 'Priya Mehta'): UserId => {
    const userId = asId<'UserId'>(nextId('0000aaaa'));
    base.store.registerReviewer(userId, displayName);
    return userId;
  };
  const linkCustomer = (organizationId: OrganizationId, userId: UserId | null): CustomerId => {
    const customerId = asId<'CustomerId'>(nextId('0000dddd'));
    base.store.addCustomer(organizationId, customerId, userId);
    return customerId;
  };
  const customerOf = (organizationId: OrganizationId, userId: UserId | null): CustomerId => {
    const existing = [...base.store.customers.values()].find(
      (c) => userId !== null && c.organizationId === organizationId && c.userId === userId,
    );
    return existing === undefined
      ? linkCustomer(organizationId, userId)
      : asId<'CustomerId'>(existing.customerId);
  };

  return {
    ...base,
    clock,
    ids,
    logger,
    bus,
    subscribe: (handlers) =>
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger)),
    anonymousContext: () => createActorContext({ clock, logger }),
    customerContext,
    memberContext,
    newReviewer,
    seedBusiness(seedOptions = {}) {
      const organizationId = asId<'OrganizationId'>(nextId('0000bbbb'));
      const ownerId = newReviewer('Owner Person');
      base.store.addBusiness(organizationId, { active: seedOptions.active ?? true });
      base.store.addMember(organizationId, ownerId);
      return { organizationId, ownerId, ownerCtx: memberContext(organizationId, ownerId, '*') };
    },
    seedProduct(organizationId, productOptions = {}) {
      const productId = nextId('0000cccc');
      base.store.addProduct(organizationId, productId, productOptions);
      return productId;
    },
    linkCustomer: (organizationId, userId) => linkCustomer(organizationId, userId),
    seedInvoice(input) {
      const invoiceId = nextId('0000eeee');
      const customerId = customerOf(input.organizationId, input.reviewerId);
      const issuedDaysAgo = input.issuedDaysAgo === undefined ? 5 : input.issuedDaysAgo;
      base.store.addInvoice({
        invoiceId,
        organizationId: input.organizationId,
        customerId,
        status: input.status ?? 'paid',
        isProforma: input.isProforma ?? false,
        issuedAt:
          issuedDaysAgo === null ? null : new Date(clock.now().getTime() - issuedDaysAgo * DAY_MS),
        productIds: input.productIds ?? [],
      });
      return invoiceId;
    },
    seedPhoto(ownerId, photoOptions = {}) {
      const fileId = nextId('0000ffff');
      base.store.addPhoto(fileId, ownerId, photoOptions);
      return fileId;
    },
    async post(userId, input) {
      const posted = await base.module.useCases.postReview.execute(input, customerContext(userId));
      if (!posted.ok) throw new Error(`post failed: ${posted.error.toString()}`);
      return posted.value;
    },
  };
}
