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
  createActorContext,
  type ActorContext,
  type EntitlementService,
  type FeatureKey,
  type LimitKey,
  type LimitStatus,
  type OrganizationId,
} from '@pravah/kernel';
import { type VariantFacts } from '../domain/read-models';
import {
  FIXTURE_ACTOR,
  FIXTURE_ORG,
  FIXTURE_OTHER_ORG,
  LOCATION_MAIN,
  LOCATION_OTHER_ORG,
  LOCATION_WAREHOUSE,
  PRODUCT_PHONE,
  PRODUCT_RICE,
  PRODUCT_SERVICE,
  VARIANT_PHONE,
  VARIANT_RICE,
  VARIANT_SERVICE,
  aFacts,
} from '../domain/testing/fixtures';
import { type LocationId } from '../domain/types';
import { InMemoryCreditNoteReturnSource } from './credit-note-returns';
import { createInMemoryInventory, type InMemoryInventory } from './factories';
import { InMemoryVariantCatalog } from './variant-catalog';

/** Entitlement fake: everything allowed until a feature is denied. */
export class FakeEntitlementService implements EntitlementService {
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

export interface InventoryTestKit extends InMemoryInventory {
  readonly clock: FixedClock;
  readonly ids: SequentialIdGenerator;
  readonly logger: MemoryLogger;
  readonly bus: InMemoryEventBus;
  readonly entitlements: FakeEntitlementService;
  readonly variants: InMemoryVariantCatalog;
  readonly creditNotes: InMemoryCreditNoteReturnSource;
  /** Tea (pcs, cost 60.00), rice (kg), a service and a phone (serials) in the fixture organization. */
  readonly items: {
    tea: VariantFacts;
    rice: VariantFacts;
    service: VariantFacts;
    phone: VariantFacts;
  };
  /** Attach handlers so published events dispatch synchronously. */
  subscribe(handlers: readonly AnyEventHandler[]): void;
  /** A member of the fixture organization (owner wildcard by default). */
  context(
    permissions?: '*' | readonly string[],
    branchIds?: readonly LocationId[] | null,
    organizationId?: OrganizationId,
  ): ActorContext;
}

/**
 * Deterministic setup for this module and for modules that move stock: fixed clock, sequential
 * ids, in-memory bus, fake entitlements, two branches of the fixture organization (main is the
 * default) and one branch of another organization, and four registered variants.
 */
export function createInventoryTestKit(options: { now?: string } = {}): InventoryTestKit {
  const clock = new FixedClock(options.now ?? '2026-04-01T09:00:00.000Z');
  const ids = new SequentialIdGenerator();
  const logger = new MemoryLogger();
  const bus = new InMemoryEventBus();
  const entitlements = new FakeEntitlementService();
  const variants = new InMemoryVariantCatalog();
  const creditNotes = new InMemoryCreditNoteReturnSource();
  const base = createInMemoryInventory({
    clock,
    ids,
    publisher: bus,
    entitlements,
    catalog: variants,
    creditNoteReturns: creditNotes,
  });
  base.db.registerLocation(FIXTURE_ORG, LOCATION_MAIN, { isDefault: true });
  base.db.registerLocation(FIXTURE_ORG, LOCATION_WAREHOUSE, { isDefault: false });
  base.db.registerLocation(FIXTURE_OTHER_ORG, LOCATION_OTHER_ORG, { isDefault: true });
  const items = {
    tea: variants.register(aFacts()),
    rice: variants.register(
      aFacts({
        variantId: VARIANT_RICE,
        productId: PRODUCT_RICE,
        productName: 'Basmati Rice',
        sku: 'RICE-1KG',
        barcode: null,
        unit: 'kg',
        costPrice: 9000n,
      }),
    ),
    service: variants.register(
      aFacts({
        variantId: VARIANT_SERVICE,
        productId: PRODUCT_SERVICE,
        productName: 'Delivery',
        sku: 'SVC',
        barcode: null,
        tracked: false,
        costPrice: null,
      }),
    ),
    phone: variants.register(
      aFacts({
        variantId: VARIANT_PHONE,
        productId: PRODUCT_PHONE,
        productName: 'Phone',
        sku: 'PHONE',
        barcode: null,
        costPrice: 800000n,
      }),
    ),
  };
  return {
    ...base,
    clock,
    ids,
    logger,
    bus,
    entitlements,
    variants,
    creditNotes,
    items,
    subscribe: (handlers) =>
      bus.attach(new EventDispatcher(handlers, new InMemoryProcessedEventStore(), logger)),
    context: (permissions = '*', branchIds = null, organizationId = FIXTURE_ORG) =>
      createActorContext({
        organizationId,
        actorId: FIXTURE_ACTOR,
        permissions,
        branchIds,
        clock,
        logger,
        correlationId: 'test-correlation',
      }),
  };
}
