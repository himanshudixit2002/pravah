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
  unwrapOrThrow,
  type ActorContext,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { InMemoryFileLookup } from './file-lookup';
import { createInMemoryCatalog, type InMemoryCatalog } from './factories';
import { type CategoryDto } from '../contracts/category';
import { type ProductDto, type ProductInput } from '../contracts/product';

/** Entitlement fake: everything allowed until a feature is denied or a limit set. */
export class FakeEntitlementService implements EntitlementService {
  private readonly limits = new Map<LimitKey, { limit: number | null; used: number }>();
  private readonly denied = new Set<FeatureKey>();

  setLimit(key: LimitKey, limit: number | null, used = 0): void {
    this.limits.set(key, { limit, used });
  }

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
    const entry = this.limits.get(key) ?? { limit: null, used: 0 };
    const remaining = entry.limit === null ? null : Math.max(entry.limit - entry.used, 0);
    return Promise.resolve({ key, limit: entry.limit, used: entry.used, remaining });
  }
}

/*
 * Tenants and owners of the kit. The values equal `WELL_KNOWN` in `@pravah/testing` so tests can mix
 * both, but this file must not import that package: it is a dev dependency (and loads Vitest), while
 * the kit is part of the public API that runtime code imports.
 */
export const TEST_ORGANIZATION_A = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
) as OrganizationId;
export const TEST_ORGANIZATION_B = asId<'OrganizationId'>(
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
) as OrganizationId;
export const TEST_OWNER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const TEST_OWNER_B = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001') as UserId;
export const MEMBER_A = 'aaaaaaaa-0000-4000-8000-0000000000a2' as UserId;
export const IMAGE_FILE = '40000000-0000-4000-8000-000000000001';
export const IMAGE_FILE_2 = '40000000-0000-4000-8000-000000000002';

/** Deterministic fakes a use-case test needs, built from runtime packages only. */
export interface CatalogTestHarness {
  readonly clock: FixedClock;
  readonly logger: MemoryLogger;
  readonly random: SeededRandomnessSource;
  readonly bus: InMemoryEventBus;
  readonly processed: InMemoryProcessedEventStore;
  /** Attach handlers to the bus so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
}

function createHarness(now: string): CatalogTestHarness {
  const clock = new FixedClock(now);
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const processed = new InMemoryProcessedEventStore();
  return {
    clock,
    logger,
    random: new SeededRandomnessSource(42),
    bus,
    processed,
    subscribe(handlers) {
      bus.attach(new EventDispatcher(handlers, processed, logger));
    },
  };
}

export interface ContextOptions {
  readonly permissions?: readonly string[] | '*' | undefined;
  readonly organizationId?: OrganizationId | null | undefined;
  readonly actorId?: UserId | null | undefined;
}

/** Deterministic wiring for use-case tests: fixed clock, sequential ids, in-memory adapters, event bus. */
export interface CatalogTestKit extends InMemoryCatalog {
  readonly harness: CatalogTestHarness;
  readonly sequence: SequentialIdGenerator;
  readonly entitlements: FakeEntitlementService;
  readonly files: InMemoryFileLookup;
  readonly ownerA: ActorContext;
  readonly ownerB: ActorContext;
  readonly anonymous: ActorContext;
  context(options?: ContextOptions): ActorContext;
  /** A minimal valid product input (one image, one variant). */
  productInput(overrides?: Partial<ProductInput>): ProductInput;
  /** Creates a product through the real use case. */
  seedProduct(overrides?: Partial<ProductInput>, ctx?: ActorContext): Promise<ProductDto>;
  seedCategory(name: string, parentId?: string | null, ctx?: ActorContext): Promise<CategoryDto>;
}

export function createCatalogTestKit(options: { now?: string } = {}): CatalogTestKit {
  const harness = createHarness(options.now ?? '2026-04-01T09:00:00.000Z');
  const sequence = new SequentialIdGenerator();
  const entitlements = new FakeEntitlementService();
  const files = new InMemoryFileLookup();
  files.register(TEST_ORGANIZATION_A, IMAGE_FILE, IMAGE_FILE_2);
  files.register(TEST_ORGANIZATION_B, IMAGE_FILE);
  const catalog = createInMemoryCatalog({
    clock: harness.clock,
    ids: sequence,
    publisher: harness.bus,
    entitlements,
    files,
  });
  const context = (input: ContextOptions = {}): ActorContext =>
    createActorContext({
      clock: harness.clock,
      logger: harness.logger,
      correlationId: 'corr-test',
      organizationId:
        input.organizationId === undefined ? TEST_ORGANIZATION_A : input.organizationId,
      actorId: input.actorId === undefined ? MEMBER_A : input.actorId,
      permissions: input.permissions ?? ['product.view', 'product.manage', 'product.publish'],
    });
  const ownerA = context({ actorId: TEST_OWNER_A, permissions: '*' });
  const kit: CatalogTestKit = {
    ...catalog,
    harness,
    sequence,
    entitlements,
    files,
    ownerA,
    ownerB: context({
      organizationId: TEST_ORGANIZATION_B,
      actorId: TEST_OWNER_B,
      permissions: '*',
    }),
    anonymous: context({ actorId: null, organizationId: null, permissions: [] }),
    context,
    productInput: (overrides = {}) => ({
      name: 'Masala Chai',
      tax: { hsnSac: '0902', taxRateBasisPoints: 500 },
      variants: [
        {
          sku: 'CHAI-250',
          pricing: {
            selling: { amount: '10000', currency: 'INR' },
            mrp: { amount: '12000', currency: 'INR' },
          },
        },
      ],
      media: [{ fileId: IMAGE_FILE, kind: 'image' }],
      ...overrides,
    }),
    seedProduct: async (overrides = {}, ctx = ownerA) =>
      unwrapOrThrow(await catalog.createProduct.execute(kit.productInput(overrides), ctx)),
    seedCategory: async (name, parentId = null, ctx = ownerA) =>
      unwrapOrThrow(await catalog.createCategory.execute({ name, parentId }, ctx)),
  };
  return kit;
}
