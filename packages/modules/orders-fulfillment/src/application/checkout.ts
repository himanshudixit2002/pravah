import { asId, err, ok, type DomainError, type Result, type UserId } from '@pravah/kernel';
import { type z } from 'zod';
import { type QuoteCartInputSchema } from '../contracts/place-order';
import { createDeliveryAddress } from '../domain/address';
import { OrderErrors } from '../domain/errors';
import { type CatalogItem, type CheckoutRequest, type DraftContext } from '../domain/order-draft';
import { type VariantId } from '../domain/types';
import { type OrdersFulfillmentDeps } from './deps';
import { moneyOf, scaledOf } from './validate';

export type CartInput = z.output<typeof QuoteCartInputSchema>;

type Deps = Pick<
  OrdersFulfillmentDeps,
  'storefronts' | 'settings' | 'catalog' | 'stock' | 'serviceAreas'
>;

/**
 * Everything checkout reads before the domain decides: the storefront's ordering settings, the
 * order settings, current catalog items, stock and the service-area verdict. Shared by `PlaceOrder`
 * and `QuoteCart` so a quote and an order are judged by the same facts.
 */
export async function loadCheckoutContext(
  deps: Deps,
  cart: CartInput,
  now: Date,
): Promise<Result<DraftContext, DomainError>> {
  const organizationId = asId<'OrganizationId'>(cart.organizationId);
  const storefront = await deps.storefronts.get(organizationId);
  if (!storefront.ok) return storefront;
  if (storefront.value === null) return err(OrderErrors.StorefrontClosed());
  const settings = await deps.settings.get(organizationId);
  if (!settings.ok) return settings;
  const variantIds: VariantId[] = [
    ...new Set(cart.lines.map((l) => asId<'VariantId'>(l.variantId))),
  ];
  const items = await deps.catalog.items(organizationId, variantIds);
  if (!items.ok) return items;
  const byVariant = new Map<string, CatalogItem>(items.value.map((i) => [i.snapshot.variantId, i]));
  const tracked = variantIds.filter((id) => byVariant.get(id)?.tracked === true);
  const inStock =
    tracked.length === 0
      ? ok(new Map<string, boolean>())
      : await deps.stock.inStock(organizationId, tracked);
  if (!inStock.ok) return inStock;
  let serviceArea: DraftContext['serviceArea'] = null;
  if (cart.fulfilment === 'delivery' && cart.deliveryAddress !== null) {
    const address = createDeliveryAddress(cart.deliveryAddress);
    if (address.ok) {
      const verdict = await deps.serviceAreas.check(organizationId, address.value);
      if (!verdict.ok) return verdict;
      serviceArea = verdict.value;
    }
  }
  return ok({
    storefront: storefront.value,
    settings: settings.value,
    items: byVariant,
    inStock: inStock.value,
    serviceArea,
    now,
  });
}

export function toCheckoutRequest(
  cart: CartInput,
  userId: UserId,
  extra: {
    readonly notes: string | null;
    readonly customerName: string;
    readonly idempotencyKey: string;
  },
): CheckoutRequest {
  return {
    organizationId: asId<'OrganizationId'>(cart.organizationId),
    userId,
    branchId: cart.branchId === null ? null : asId<'BranchId'>(cart.branchId),
    choice: cart.fulfilment,
    paymentMode: cart.paymentMode,
    address: cart.deliveryAddress,
    slot: cart.deliverySlot,
    notes: extra.notes,
    customerName: extra.customerName,
    lines: cart.lines.map((l) => ({
      variantId: asId<'VariantId'>(l.variantId),
      quantityScaled: scaledOf(l.quantity),
      expectedUnitPrice: l.expectedUnitPrice === null ? null : moneyOf(l.expectedUnitPrice),
    })),
    idempotencyKey: extra.idempotencyKey,
  };
}
