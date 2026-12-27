import { EventDispatcher, InMemoryEventBus, InMemoryProcessedEventStore, type AnyEventHandler } from '@pravah/events';
import {
  FixedClock,
  MemoryLogger,
  SequentialIdGenerator,
  asId,
  createActorContext,
  type ActorContext,
  type BranchId,
  type CustomerId,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
  type UserId,
} from '@pravah/kernel';
import { systemContext } from '../application/access';
import { type LineSnapshot } from '../domain/line';
import { defaultSalesSettings } from '../domain/settings';
import { createInMemorySales, type InMemorySales } from './factories';
import { InMemoryStockGateway } from './in-memory/services';
import { MockDocumentShareSender, MockRewardsRedemption } from './mocks';

/** Entitlements a test can switch: every feature on and nothing limited unless set. */
export class FakeEntitlements implements EntitlementService {
  private readonly off = new Set<FeatureKey>();
  private readonly limits = new Map<LimitKey, { limit: number | null; used: number }>();

  disable(feature: FeatureKey): void {
    this.off.add(feature);
  }

  setLimit(key: LimitKey, limit: number | null, used = 0): void {
    this.limits.set(key, { limit, used });
  }

  can(_org: OrganizationId, feature: FeatureKey): Promise<boolean> {
    return Promise.resolve(!this.off.has(feature));
  }

  limit(_org: OrganizationId, key: LimitKey): Promise<LimitStatus> {
    const l = this.limits.get(key) ?? { limit: null, used: 0 };
    return Promise.resolve({ key, limit: l.limit, used: l.used, remaining: l.limit === null ? null : Math.max(l.limit - l.used, 0) });
  }
}

export const KIT = {
  org: asId<'OrganizationId'>('a0000000-0000-4000-8000-000000000001') as OrganizationId,
  otherOrg: asId<'OrganizationId'>('b0000000-0000-4000-8000-000000000001') as OrganizationId,
  branch: asId<'BranchId'>('a0000000-0000-4000-8000-0000000000b1') as BranchId,
  otherBranch: asId<'BranchId'>('a0000000-0000-4000-8000-0000000000b2') as BranchId,
  owner: asId<'UserId'>('a0000000-0000-4000-8000-0000000000e1') as UserId,
  cashier: asId<'UserId'>('a0000000-0000-4000-8000-0000000000e2') as UserId,
  buyer: asId<'UserId'>('a0000000-0000-4000-8000-0000000000e3') as UserId,
  customer: asId<'CustomerId'>('a0000000-0000-4000-8000-0000000000c1') as CustomerId,
  b2bCustomer: asId<'CustomerId'>('a0000000-0000-4000-8000-0000000000c2') as CustomerId,
  tea: 'a0000000-0000-4000-8000-0000000000a1',
  laptop: 'a0000000-0000-4000-8000-0000000000a2',
  repair: 'a0000000-0000-4000-8000-0000000000a3',
} as const;

const snapshot = (variantId: string, patch: Partial<LineSnapshot>): LineSnapshot => ({
  productId: variantId.replace(/a(\d)$/, 'f$1'),
  variantId,
  productType: 'product',
  name: 'Item',
  variantName: null,
  sku: null,
  barcode: null,
  hsnSac: null,
  unit: 'pcs',
  taxRateBasisPoints: 1800,
  cessBasisPoints: 0,
  isTaxInclusive: false,
  sellingPrice: { amount: '10000', currency: 'INR' },
  mrp: null,
  categoryId: null,
  categoryPath: null,
  ...patch,
});

export interface SalesTestKit extends InMemorySales {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly bus: InMemoryEventBus;
  readonly stock: InMemoryStockGateway;
  readonly rewards: MockRewardsRedemption;
  readonly share: MockDocumentShareSender;
  readonly entitlements: FakeEntitlements;
  readonly logger: MemoryLogger;
  readonly ownerCtx: ActorContext;
  readonly cashierCtx: ActorContext;
  readonly buyerCtx: ActorContext;
  readonly systemCtx: ActorContext;
  member(permissions: readonly string[], branchIds?: readonly BranchId[] | null): ActorContext;
  /** Dispatches published events to the handlers synchronously (with dedupe by event id). */
  subscribe(handlers: readonly AnyEventHandler[]): void;
}

/**
 * A seeded in-memory sales module: one organization (Maharashtra, '27'), three products (tea 5%
 * MRP-inclusive, laptop 18%, repair service 18%), a walk-in-friendly customer linked to a platform
 * user and a Karnataka B2B customer; owner, cashier, customer and system contexts.
 */
export function createSalesTestKit(options: { now?: string } = {}): SalesTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-10T05:30:00.000Z');
  const ids = new SequentialIdGenerator();
  const bus = new InMemoryEventBus();
  const stock = new InMemoryStockGateway();
  const rewards = new MockRewardsRedemption();
  const share = new MockDocumentShareSender();
  const entitlements = new FakeEntitlements();
  const logger = new MemoryLogger();
  const sales = createInMemorySales({ publisher: bus, ids, clock, stock, rewards, share, entitlements, logger, publicBaseUrl: 'https://pravah.test' });
  sales.settings.set(KIT.org, defaultSalesSettings({ supplierStateCode: '27', gstin: '27AAPFU0939F1ZV' }));
  sales.catalog.add(KIT.org, snapshot(KIT.tea, { name: 'Masala Tea', unit: 'pcs', taxRateBasisPoints: 500, isTaxInclusive: true, sellingPrice: { amount: '2000', currency: 'INR' }, barcode: '8901234567890', sku: 'TEA-1', hsnSac: '0902' }));
  sales.catalog.add(KIT.org, snapshot(KIT.laptop, { name: 'Laptop', taxRateBasisPoints: 1800, sellingPrice: { amount: '5000000', currency: 'INR' }, sku: 'LAP-1', hsnSac: '84713010' }));
  sales.catalog.add(KIT.org, snapshot(KIT.repair, { name: 'Repair service', productType: 'service', taxRateBasisPoints: 1800, sellingPrice: { amount: '50000', currency: 'INR' }, hsnSac: '998713' }));
  sales.customers.add(
    KIT.org,
    { id: KIT.customer, isActive: true, snapshot: { name: 'Asha Mehta', phone: '+919876543210', email: 'asha@example.com', gstin: null, address: null } },
    KIT.buyer,
  );
  sales.customers.add(KIT.org, {
    id: KIT.b2bCustomer,
    isActive: true,
    snapshot: {
      name: 'Bengaluru Traders',
      phone: null,
      email: 'accounts@blrtraders.example',
      gstin: '29AAPFU0939F1ZV',
      address: { line1: '1 MG Road', line2: null, city: 'Bengaluru', stateCode: '29', pincode: '560001', country: 'IN' },
    },
  });
  const member = (permissions: readonly string[], branchIds: readonly BranchId[] | null = null) =>
    createActorContext({ organizationId: KIT.org, actorId: KIT.cashier, permissions, branchIds, clock, logger, correlationId: 'test' });
  return {
    ...sales,
    clock,
    ids,
    bus,
    stock,
    rewards,
    share,
    entitlements,
    logger,
    ownerCtx: createActorContext({ organizationId: KIT.org, actorId: KIT.owner, permissions: '*', clock, logger, correlationId: 'test' }),
    cashierCtx: member(['invoice.view', 'invoice.create', 'invoice.issue', 'payment.record', 'pos.use', 'customer.view'], [KIT.branch]),
    buyerCtx: createActorContext({ actorId: KIT.buyer, clock, logger, correlationId: 'test' }),
    systemCtx: systemContext({ organizationId: KIT.org, correlationId: 'job', clock, logger }),
    member,
    subscribe(handlers) {
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger));
    },
  };
}
