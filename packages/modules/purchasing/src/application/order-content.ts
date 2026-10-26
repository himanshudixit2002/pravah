import { Money, Quantity, err, ok, type AsyncResult, type OrganizationId } from '@pravah/kernel';
import { type z } from 'zod';
import { type PurchaseOrderLineInputSchema } from '../contracts/purchase-orders';
import { lineValue } from '../domain/amounts';
import { PurchasingErrors } from '../domain/errors';
import { type ProductFacts } from '../domain/ports';
import { type PurchaseOrderContent, type PurchaseOrderLine } from '../domain/purchase-order';
import { documentTotals } from '../domain/taxes';
import { type LocationId, type VariantId } from '../domain/types';
import { type VendorProps } from '../domain/vendor';
import { type PurchasingDeps } from './deps';
import { computeTaxes, resolveTaxContext } from './tax';
import { moneyOf, textOrNull } from './validate';

/** Documents are kept in the organization's currency; the GST ledger takes rupees only. */
export const DOCUMENT_CURRENCY = 'INR';

type OrderLineInput = z.output<typeof PurchaseOrderLineInputSchema>;

export interface OrderContentInput {
  readonly locationId?: string | null | undefined;
  readonly orderedAt?: string | undefined;
  readonly expectedAt?: string | null | undefined;
  readonly notes?: string | null | undefined;
  readonly lines: readonly OrderLineInput[];
}

/** Catalog facts by variant id; a missing variant is `PURCHASING_PRODUCT_NOT_FOUND`. */
export async function factsFor(
  deps: Pick<PurchasingDeps, 'catalog'>,
  organizationId: OrganizationId,
  variantIds: readonly string[],
): AsyncResult<ReadonlyMap<string, ProductFacts>> {
  const unique = [...new Set(variantIds)] as VariantId[];
  if (unique.length === 0) return ok(new Map());
  const found = await deps.catalog.snapshots(organizationId, unique);
  if (!found.ok) return found;
  const byId = new Map(found.value.map((f) => [f.variantId as string, f]));
  const missing = unique.find((id) => !byId.has(id));
  return missing === undefined
    ? ok(byId)
    : err(PurchasingErrors.ProductNotFound({ variantId: missing }));
}

/**
 * Prices order lines from the catalog (cost price and GST rate unless given), freezes the product
 * facts on the line and estimates the GST the vendor will charge.
 */
export async function buildOrderContent(
  deps: Pick<PurchasingDeps, 'catalog' | 'business' | 'taxCalculator' | 'ids'>,
  organizationId: OrganizationId,
  vendor: VendorProps,
  input: OrderContentInput,
  now: Date,
): AsyncResult<PurchaseOrderContent> {
  const facts = await factsFor(
    deps,
    organizationId,
    input.lines.map((l) => l.variantId),
  );
  if (!facts.ok) return facts;
  const drafts: Omit<PurchaseOrderLine, 'taxAmount'>[] = [];
  for (const [index, line] of input.lines.entries()) {
    const product = facts.value.get(line.variantId);
    if (product === undefined)
      return err(PurchasingErrors.ProductNotFound({ variantId: line.variantId }));
    if (product.type === 'service')
      return err(PurchasingErrors.NotStockable({ variantId: line.variantId }));
    const quantity = Quantity.of(line.quantity, product.unit);
    const unitCost =
      line.unitCost === undefined
        ? ok(product.costPrice ?? Money.zero(DOCUMENT_CURRENCY))
        : moneyOf(line.unitCost);
    if (!unitCost.ok) return unitCost;
    drafts.push({
      id: deps.ids.next<'PurchaseOrderLineId'>(),
      lineNo: index + 1,
      productId: product.productId,
      variantId: product.variantId,
      description: line.description ?? product.name,
      hsnSac: product.hsnSac,
      quantity,
      unitCost: unitCost.value,
      taxRateBasisPoints: line.taxRateBasisPoints ?? product.taxRateBasisPoints,
      cessBasisPoints: product.cessBasisPoints,
      taxableAmount: lineValue(unitCost.value, quantity),
      receivedQuantity: Quantity.zero(product.unit),
    });
  }
  const context = await resolveTaxContext(deps.business, organizationId, vendor, {
    reverseCharge: false,
  });
  if (!context.ok) return context;
  const taxes = computeTaxes(
    deps.taxCalculator,
    context.value,
    drafts.map((d) => ({
      lineId: d.id,
      amount: d.taxableAmount,
      quantity: d.quantity,
      rateBasisPoints: d.taxRateBasisPoints,
      cessBasisPoints: d.cessBasisPoints,
      supplyType: 'taxable',
    })),
    DOCUMENT_CURRENCY,
  );
  if (!taxes.ok) return taxes;
  const lines = drafts.map((d, i) => ({
    ...d,
    taxAmount: taxes.value.lines[i]?.taxAmount ?? Money.zero(DOCUMENT_CURRENCY),
  }));
  return ok({
    vendorId: vendor.id,
    locationId:
      input.locationId === undefined || input.locationId === null
        ? null
        : (input.locationId as LocationId),
    orderedAt: input.orderedAt === undefined ? now : new Date(input.orderedAt),
    expectedAt:
      input.expectedAt === undefined || input.expectedAt === null
        ? null
        : new Date(input.expectedAt),
    currency: DOCUMENT_CURRENCY,
    notes: textOrNull(input.notes),
    lines,
    taxBreakup: taxes.value.breakup,
    totals: documentTotals(lines, DOCUMENT_CURRENCY, false),
  });
}
