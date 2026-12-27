import { createCatalogTestKit } from '@pravah/catalog';
import { CatalogVariantCatalog, createInMemoryInventory, receiveStock } from '@pravah/inventory';
import { asId, unwrapOrThrow } from '@pravah/kernel';
import { describe, expect, it } from 'vitest';
import { createOrdersFulfillmentModule } from '../../application/module';
import { FIXTURE_BRANCH, FIXTURE_ORG, FIXTURE_STAFF } from '../../domain/testing/fixtures';
import { createInMemoryOrdersFulfillment } from '../in-memory-factory';
import { createOrdersTestKit } from '../test-kit';
import { CatalogOrderCatalog } from './catalog-order-catalog';
import { InventoryStockReservations } from './inventory-stock-reservations';

/**
 * The real catalog and inventory modules (in memory) behind the orders module: published products
 * become orderable lines, confirming reserves stock in inventory, cancelling releases it, delivering
 * issues it and a completed return brings it back, through the same calls the SQL makes.
 */
async function wired() {
  const catalogKit = createCatalogTestKit({ now: '2026-04-01T03:30:00.000Z' });
  const product = await catalogKit.seedProduct({ status: 'active' });
  unwrapOrThrow(
    await catalogKit.publishToMarketplace.execute(
      { productId: product.id, featured: false },
      catalogKit.ownerA,
    ),
  );
  const variantId = asId<'VariantId'>(product.variants[0]?.id ?? '');
  const kit = createOrdersTestKit();
  const inventory = createInMemoryInventory({
    clock: kit.clock,
    ids: kit.ids,
    catalog: new CatalogVariantCatalog(catalogKit.deps.products),
  });
  inventory.db.registerLocation(FIXTURE_ORG, FIXTURE_BRANCH, { isDefault: true });
  unwrapOrThrow(
    await receiveStock(
      inventory.deps,
      {
        organizationId: FIXTURE_ORG,
        locationId: FIXTURE_BRANCH,
        reference: { type: 'opening', id: 'a1000000-0000-4000-8000-000000000001' },
        lines: [
          {
            variantId,
            productId: null,
            quantity: 10_000n,
            unitCost: null,
            batchId: null,
            batch: null,
            serialNumbers: [],
          },
        ],
        receivedAt: null,
      },
      { actorId: null, correlationId: 'opening', causationId: null, now: kit.clock.now() },
    ),
  );
  const base = createInMemoryOrdersFulfillment({
    clock: kit.clock,
    ids: kit.ids,
    reservations: new InventoryStockReservations(inventory.deps, kit.clock),
  });
  const store = base.fakes.store;
  for (const [id, ref] of kit.module.fakes.store.organizations) store.organizations.set(id, ref);
  const storefront = unwrapOrThrow(await kit.module.deps.storefronts.get(FIXTURE_ORG));
  if (storefront === null) throw new Error('the test kit always has a storefront');
  base.fakes.storefronts.set(storefront);
  const module = createOrdersFulfillmentModule({
    ...base.deps,
    catalog: new CatalogOrderCatalog(catalogKit.deps.products),
  });
  const level = async () =>
    unwrapOrThrow(await inventory.deps.stock.findLevel(FIXTURE_ORG, variantId, FIXTURE_BRANCH));
  const checkout = (key: string) =>
    kit.checkout({
      idempotencyKey: key,
      lines: [
        { variantId, quantity: '2', expectedUnitPrice: { amount: '10000', currency: 'INR' } },
      ],
    });
  return { kit, module, level, checkout, staff: kit.staff(), catalogKit, product };
}

describe('orders with the real catalog and inventory', () => {
  it('reserves on confirm, issues on delivery and restocks a completed return', async () => {
    const { kit, module, level, checkout, staff } = await wired();
    const order = unwrapOrThrow(
      await module.useCases.placeOrder.execute(checkout('integration-1'), kit.shopper()),
    ).order;
    expect((await level())?.reserved).toBe(0n);
    unwrapOrThrow(await module.useCases.confirmOrder.execute({ orderId: order.id }, staff));
    expect((await level())?.reserved).toBe(2000n);
    unwrapOrThrow(await module.useCases.packOrder.execute({ orderId: order.id }, staff));
    unwrapOrThrow(
      await module.useCases.startDelivery.execute(
        { orderId: order.id, assigneeUserId: FIXTURE_STAFF },
        staff,
      ),
    );
    const delivered = unwrapOrThrow(
      await module.useCases.markDelivered.execute(
        { orderId: order.id, paymentCollected: true },
        staff,
      ),
    );
    expect(delivered.status).toBe('delivered');
    expect(await level()).toMatchObject({ onHand: 8000n, reserved: 0n });
    const line = delivered.lines[0];
    if (line === undefined) throw new Error('line missing');
    const request = unwrapOrThrow(
      await module.useCases.requestReturn.execute(
        {
          orderId: order.id,
          reason: 'Damaged box',
          lines: [{ orderLineId: line.id, quantity: '1' }],
        },
        kit.shopper(),
      ),
    );
    unwrapOrThrow(await module.useCases.approveReturn.execute({ returnId: request.id }, staff));
    unwrapOrThrow(await module.useCases.completeReturn.execute({ returnId: request.id }, staff));
    expect((await level())?.onHand).toBe(9000n);
  });

  it('releases the reservation when the business cancels and refuses unpublished products', async () => {
    const { kit, module, level, checkout, staff, catalogKit, product } = await wired();
    const order = unwrapOrThrow(
      await module.useCases.placeOrder.execute(checkout('integration-2'), kit.shopper()),
    ).order;
    unwrapOrThrow(await module.useCases.confirmOrder.execute({ orderId: order.id }, staff));
    expect((await level())?.reserved).toBe(2000n);
    unwrapOrThrow(
      await module.useCases.cancelOrder.execute(
        { orderId: order.id, reason: 'No rider today' },
        staff,
      ),
    );
    expect((await level())?.reserved).toBe(0n);
    unwrapOrThrow(
      await catalogKit.unpublishProduct.execute({ productId: product.id }, catalogKit.ownerA),
    );
    const refused = await module.useCases.placeOrder.execute(
      checkout('integration-3'),
      kit.shopper(),
    );
    expect(refused.ok || refused.error.code).toBe('ORDER_PRODUCT_UNAVAILABLE');
  });
});
