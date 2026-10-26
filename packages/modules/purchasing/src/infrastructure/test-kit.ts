import {
  EventDispatcher,
  InMemoryEventBus,
  InMemoryProcessedEventStore,
  type AnyEventHandler,
} from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  Money,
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
  type UnitCode,
  type UserId,
} from '@pravah/kernel';
import { type VendorDto, type CreateVendorInput } from '../contracts/vendors';
import { type ProductFacts } from '../domain/ports';
import { createInMemoryPurchasing, type InMemoryPurchasing } from './factories';
import {
  InMemoryBusinessProfiles,
  InMemoryProductCatalog,
  RecordingInventoryGateway,
} from './in-memory';

/** Same tenants and owners as `WELL_KNOWN` in `@pravah/testing`, so tests can mix both. */
export const PURCHASING_ORG_A = asId<'OrganizationId'>(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
) as OrganizationId;
export const PURCHASING_ORG_B = asId<'OrganizationId'>(
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
) as OrganizationId;
export const PURCHASING_OWNER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000001') as UserId;
export const PURCHASING_OWNER_B = asId<'UserId'>('bbbbbbbb-0000-4000-8000-000000000001') as UserId;
export const PURCHASING_MEMBER_A = asId<'UserId'>('aaaaaaaa-0000-4000-8000-000000000002') as UserId;
export const MAIN_BRANCH_A = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b001') as BranchId;
export const SECOND_BRANCH_A = asId<'BranchId'>('aaaaaaaa-0000-4000-8000-00000000b002') as BranchId;
export const MAIN_BRANCH_B = asId<'BranchId'>('bbbbbbbb-0000-4000-8000-00000000b001') as BranchId;

/** Entitlement fake: everything allowed until a feature is denied. */
export class FakePurchasingEntitlements implements EntitlementService {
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

export interface ContextOptions {
  readonly organizationId?: OrganizationId | null;
  readonly actorId?: UserId | null;
  readonly permissions?: '*' | readonly string[];
  readonly branchIds?: readonly BranchId[] | null;
}

export interface PurchasingTestKit extends InMemoryPurchasing {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly entitlements: FakePurchasingEntitlements;
  readonly catalog: InMemoryProductCatalog;
  readonly business: InMemoryBusinessProfiles;
  readonly inventory: RecordingInventoryGateway;
  readonly ownerA: ActorContext;
  readonly ownerB: ActorContext;
  /** The event worker / scheduled jobs. */
  readonly service: ActorContext;
  context(options?: ContextOptions): ActorContext;
  /** Attach handlers so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
  /** Registers a catalog variant for an organization and returns its facts. */
  seedProduct(overrides?: Partial<ProductFacts>, organizationId?: OrganizationId): ProductFacts;
  /** Creates a vendor through the real use case. */
  seedVendor(input?: Partial<CreateVendorInput>, ctx?: ActorContext): Promise<VendorDto>;
}

/**
 * Deterministic setup for this module and modules that depend on it: fixed clock, sequential ids,
 * event bus, fake entitlements, a catalog and business profiles for two tenants (both in
 * Maharashtra, state 27, with a default branch). Built from runtime packages only (no Vitest).
 */
export function createPurchasingTestKit(options: { now?: string } = {}): PurchasingTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-10T06:30:00.000Z');
  const ids = new SequentialIdGenerator();
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const entitlements = new FakePurchasingEntitlements();
  const catalog = new InMemoryProductCatalog();
  const business = new InMemoryBusinessProfiles();
  const inventory = new RecordingInventoryGateway();
  business.set(PURCHASING_ORG_A, { stateCode: '27', defaultLocationId: MAIN_BRANCH_A });
  business.set(PURCHASING_ORG_B, { stateCode: '27', defaultLocationId: MAIN_BRANCH_B });
  const base = createInMemoryPurchasing({
    clock,
    ids,
    publisher: bus,
    entitlements,
    catalog,
    business,
    inventory,
  });
  const context = (input: ContextOptions = {}): ActorContext =>
    createActorContext({
      organizationId: input.organizationId === undefined ? PURCHASING_ORG_A : input.organizationId,
      actorId: input.actorId === undefined ? PURCHASING_MEMBER_A : input.actorId,
      permissions: input.permissions ?? ['purchase.manage', 'expense.manage'],
      branchIds: input.branchIds ?? null,
      clock,
      logger,
      correlationId: 'corr-purchasing',
    });
  const ownerA = context({ actorId: PURCHASING_OWNER_A, permissions: '*' });
  let products = 0;
  return {
    ...base,
    clock,
    ids,
    logger,
    bus,
    entitlements,
    catalog,
    business,
    inventory,
    ownerA,
    ownerB: context({
      organizationId: PURCHASING_ORG_B,
      actorId: PURCHASING_OWNER_B,
      permissions: '*',
    }),
    service: createActorContext({ permissions: '*', clock, logger, correlationId: 'corr-job' }),
    context,
    subscribe: (handlers) =>
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger)),
    seedProduct(overrides = {}, organizationId = PURCHASING_ORG_A) {
      products += 1;
      const suffix = products.toString(16).padStart(4, '0');
      const unit: UnitCode = overrides.unit ?? 'pcs';
      const facts: ProductFacts = {
        productId: asId<'ProductId'>(`dddddddd-0000-4000-8000-00000000${suffix}`),
        variantId: asId<'VariantId'>(`eeeeeeee-0000-4000-8000-00000000${suffix}`),
        type: 'product',
        name: `Product ${products}`,
        sku: `SKU-${products}`,
        hsnSac: '0902',
        unit,
        taxRateBasisPoints: 1800,
        cessBasisPoints: 0,
        costPrice: Money.fromMajor(100, 'INR'),
        ...overrides,
      };
      catalog.register(organizationId, facts);
      return facts;
    },
    async seedVendor(input = {}, ctx = ownerA) {
      const created = await base.module.useCases.createVendor.execute(
        { name: 'Sharma Traders', paymentTermsDays: 30, ...input },
        ctx,
      );
      if (!created.ok) throw new Error(`seedVendor failed: ${created.error.toString()}`);
      return created.value;
    },
  };
}
