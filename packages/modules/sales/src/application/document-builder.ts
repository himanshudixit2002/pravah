import {
  CommonErrors,
  Money,
  asId,
  err,
  ok,
  type AsyncResult,
  type CustomerId,
  type DomainError,
  type OrganizationId,
  type Result,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type CommercialContent } from '../domain/commercial';
import { resolvePlaceOfSupply, type CustomerSnapshot } from '../domain/customer-snapshot';
import { type Discount } from '../domain/discount';
import { SalesErrors } from '../domain/errors';
import { type LineInput, type LineSnapshot } from '../domain/line';
import { finishPricing, prepareLines, taxRequestLines, type PricedDocument } from '../domain/pricing';
import { type SalesSettings } from '../domain/settings';
import { type DocumentContentInputSchema, type InvoiceLineInputSchema } from '../contracts/invoice-inputs';
import { type SalesDeps } from './deps';
import { discountOf, moneyIn, orNull, quantityOf } from './support';

type LineInputDto = z.output<typeof InvoiceLineInputSchema>;
type ContentDto = z.output<typeof DocumentContentInputSchema>;

/** Display name of a snapshot: "Masala Chai" or "T-shirt (M / Red)". */
export function snapshotName(s: LineSnapshot): string {
  return s.variantName === null ? s.name : `${s.name} (${s.variantName})`;
}

/**
 * Turns editor lines into domain lines. A line naming a variant is completed from its catalog
 * snapshot (description, HSN/SAC, price, rates, inclusive flag) unless the editor overrides a field;
 * the snapshot is stored on the line so later catalog edits never rewrite the document.
 */
export async function resolveLines(
  deps: Pick<SalesDeps, 'catalog' | 'ids'>,
  organizationId: OrganizationId,
  lines: readonly LineInputDto[],
  currency: string,
): AsyncResult<LineInput[]> {
  const variantIds = [...new Set(lines.flatMap((l) => (l.variantId ? [l.variantId] : [])))];
  const snapshots = new Map<string, LineSnapshot>();
  if (variantIds.length > 0) {
    const found = await deps.catalog.snapshots(organizationId, variantIds);
    if (!found.ok) return found;
    for (const s of found.value) snapshots.set(s.variantId, s);
  }
  const out: LineInput[] = [];
  for (const l of lines) {
    const snapshot = l.variantId ? (snapshots.get(l.variantId) ?? null) : null;
    if (l.variantId && snapshot === null) {
      return err(SalesErrors.ProductNotFound({ variantId: l.variantId }));
    }
    const quantity = quantityOf(l.quantity);
    if (snapshot !== null && quantity.unit !== snapshot.unit) {
      return err(SalesErrors.LineInvalid({ variantId: l.variantId, reason: `sold in ${snapshot.unit}` }));
    }
    const price = l.unitPrice ?? snapshot?.sellingPrice;
    if (price === undefined) return err(SalesErrors.LineInvalid({ reason: 'unit price required' }));
    const unitPrice = moneyIn(price, currency);
    if (!unitPrice.ok) return unitPrice;
    out.push({
      id: l.id ?? deps.ids.next(),
      productId: snapshot ? asId(snapshot.productId) : l.productId ? asId(l.productId) : null,
      variantId: l.variantId ? asId(l.variantId) : null,
      categoryId: snapshot?.categoryId ? asId(snapshot.categoryId) : null,
      description: l.description ?? (snapshot ? snapshotName(snapshot) : ''),
      hsnSac: l.hsnSac !== undefined ? l.hsnSac : (snapshot?.hsnSac ?? null),
      quantity,
      unitPrice: unitPrice.value,
      priceIncludesTax: l.priceIncludesTax ?? snapshot?.isTaxInclusive ?? false,
      discount: discountOf(l.discount),
      taxRateBasisPoints: BigInt(l.taxRateBasisPoints ?? snapshot?.taxRateBasisPoints ?? 0),
      cessBasisPoints: BigInt(l.cessBasisPoints ?? snapshot?.cessBasisPoints ?? 0),
      supplyType: l.supplyType ?? 'taxable',
      snapshot,
      batchId: orNull(l.batchId),
    });
  }
  return ok(out);
}

export interface PriceRequest {
  readonly lines: readonly LineInput[];
  readonly billDiscount: Discount | null;
  readonly extraDiscounts: readonly Money[];
  readonly placeOfSupplyStateCode: string;
  readonly reverseCharge: boolean;
  readonly settings: SalesSettings;
  /** Invoices round to the rupee; documents without a round-off (credit notes) do not. */
  readonly roundTotal: boolean;
}

/** Domain first pass → the tax engine (the tax module) → domain second pass with invariants. */
export function priceDocument(deps: Pick<SalesDeps, 'tax'>, req: PriceRequest): Result<PricedDocument, DomainError> {
  const prepared = prepareLines({
    lines: req.lines,
    billDiscount: req.billDiscount,
    extraDiscounts: req.extraDiscounts,
    currency: req.settings.currency,
  });
  if (!prepared.ok) return prepared;
  const computed = deps.tax.compute({
    supplierStateCode: req.settings.supplierStateCode ?? req.placeOfSupplyStateCode,
    placeOfSupplyStateCode: req.placeOfSupplyStateCode,
    isComposition: req.settings.isComposition,
    reverseCharge: req.reverseCharge,
    rounding: req.settings.roundingPolicy,
    roundTotal: req.roundTotal,
    lines: taxRequestLines(prepared.value),
  });
  if (!computed.ok) return computed;
  return finishPricing(prepared.value, computed.value, req.reverseCharge, req.settings.currency);
}

/** The buyer snapshot of an active customer, or null for a walk-in sale. */
export async function loadBuyer(
  deps: Pick<SalesDeps, 'customers'>,
  organizationId: OrganizationId,
  customerId: string | null,
): AsyncResult<{ customerId: CustomerId | null; customer: CustomerSnapshot | null }> {
  if (customerId === null) return ok({ customerId: null, customer: null });
  const found = await deps.customers.find(organizationId, asId<'CustomerId'>(customerId));
  if (!found.ok) return found;
  if (found.value === null || !found.value.isActive) {
    return err(SalesErrors.CustomerNotFound({ customerId }));
  }
  return ok({ customerId: found.value.id, customer: found.value.snapshot });
}

export interface BuiltContent {
  readonly content: CommercialContent;
  readonly settings: SalesSettings;
  readonly lines: readonly LineInput[];
}

/**
 * Builds the priced content shared by invoices, proformas, quotations and sales orders: settings,
 * buyer, place of supply, resolved lines, then tax.
 */
export async function buildContent(
  deps: Pick<SalesDeps, 'settings' | 'customers' | 'catalog' | 'ids' | 'tax'>,
  organizationId: OrganizationId,
  input: ContentDto,
  extraDiscounts: readonly Money[] = [],
): AsyncResult<BuiltContent> {
  const settings = await deps.settings.get(organizationId);
  if (!settings.ok) return settings;
  const buyer = await loadBuyer(deps, organizationId, orNull(input.customerId));
  if (!buyer.ok) return buyer;
  const pos = resolvePlaceOfSupply(
    orNull(input.placeOfSupplyStateCode),
    buyer.value.customer,
    settings.value.supplierStateCode,
  );
  if (!pos.ok) return pos;
  const lines = await resolveLines(deps, organizationId, input.lines, settings.value.currency);
  if (!lines.ok) return lines;
  const billDiscount = discountOf(input.billDiscount);
  if (billDiscount?.kind === 'flat' && billDiscount.amount.currency.code !== settings.value.currency) {
    return err(CommonErrors.ValidationFailed({ field: 'billDiscount', reason: 'currency' }));
  }
  const reverseCharge = input.reverseCharge ?? false;
  const priced = priceDocument(deps, {
    lines: lines.value,
    billDiscount,
    extraDiscounts,
    placeOfSupplyStateCode: pos.value,
    reverseCharge,
    settings: settings.value,
    roundTotal: true,
  });
  if (!priced.ok) return priced;
  return ok({
    settings: settings.value,
    lines: lines.value,
    content: {
      branchId: input.branchId ? asId<'BranchId'>(input.branchId) : null,
      customerId: buyer.value.customerId,
      customer: buyer.value.customer,
      placeOfSupplyStateCode: pos.value,
      supplierStateCode: settings.value.supplierStateCode ?? pos.value,
      reverseCharge,
      roundingPolicy: settings.value.roundingPolicy,
      priced: priced.value,
      billDiscount,
      notes: orNull(input.notes),
      terms: input.terms === undefined ? settings.value.terms : input.terms,
    },
  });
}
