import {
  CommonErrors,
  Currency,
  Money,
  Quantity,
  asId,
  err,
  ok,
  type AsyncResult,
  type Result,
  type UnitCode,
} from '@pravah/kernel';
import { type z } from 'zod';
import { type MediaDraft } from '../domain/media';
import { type Pricing } from '../domain/pricing';
import { type ProductDetails } from '../domain/product-details';
import { slugCandidate, slugify } from '../domain/slug';
import { type TaxProfile } from '../domain/tax';
import { CATALOG_LIMITS } from '../domain/types';
import { type VariantDraft } from '../domain/variant';
import {
  type MediaInputSchema,
  type PricingInputSchema,
  type ProductInputSchema,
  type TaxInputSchema,
  type TaxPatchInputSchema,
  type VariantInputSchema,
} from '../contracts/product';
import { type MoneyDto } from '../contracts/schemas';

type Parsed<S extends z.ZodType> = z.output<S>;

function money(dto: MoneyDto, field: string): Result<Money> {
  if (!Currency.isKnown(dto.currency)) {
    return err(
      CommonErrors.ValidationFailed({ field, reason: 'unknown currency', currency: dto.currency }),
    );
  }
  return ok(Money.fromJSON({ amount: dto.amount, currency: dto.currency }));
}

function optionalMoney(dto: MoneyDto | null, field: string): Result<Money | null> {
  return dto === null ? ok(null) : money(dto, field);
}

export function toPricing(input: Parsed<typeof PricingInputSchema>): Result<Pricing> {
  const selling = money(input.selling, 'selling');
  if (!selling.ok) return selling;
  const mrp = optionalMoney(input.mrp, 'mrp');
  if (!mrp.ok) return mrp;
  const cost = optionalMoney(input.cost, 'cost');
  if (!cost.ok) return cost;
  const tiers: Pricing['wholesaleTiers'][number][] = [];
  for (const tier of input.wholesaleTiers) {
    const price = money(tier.price, 'wholesaleTiers');
    if (!price.ok) return price;
    tiers.push({ minQuantity: tier.minQuantity, price: price.value });
  }
  return ok({
    currency: input.currency.toUpperCase(),
    mrp: mrp.value,
    selling: selling.value,
    cost: cost.value,
    wholesaleTiers: tiers,
  });
}

/** Keeps only the fields the patch actually sets, so `undefined` never overwrites a value. */
export function toTaxPatch(patch: Parsed<typeof TaxPatchInputSchema>): Partial<TaxProfile> {
  return {
    ...(patch.hsnSac === undefined ? {} : { hsnSac: patch.hsnSac }),
    ...(patch.taxRateBasisPoints === undefined
      ? {}
      : { taxRateBasisPoints: patch.taxRateBasisPoints }),
    ...(patch.cessBasisPoints === undefined ? {} : { cessBasisPoints: patch.cessBasisPoints }),
    ...(patch.isTaxInclusive === undefined ? {} : { isTaxInclusive: patch.isTaxInclusive }),
  };
}

export function toTax(input: Parsed<typeof TaxInputSchema>): TaxProfile {
  return {
    hsnSac: input.hsnSac,
    taxRateBasisPoints: input.taxRateBasisPoints,
    cessBasisPoints: input.cessBasisPoints,
    isTaxInclusive: input.isTaxInclusive,
  };
}

export function toVariantDraft(
  input: Parsed<typeof VariantInputSchema>,
  unit: UnitCode,
): Result<VariantDraft> {
  const pricing = toPricing(input.pricing);
  if (!pricing.ok) return pricing;
  const draft: VariantDraft = {
    pricing: pricing.value,
    ...(input.id === undefined ? {} : { id: asId(input.id) }),
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.options === undefined ? {} : { options: input.options }),
    ...(input.sku === undefined ? {} : { sku: input.sku }),
    ...(input.barcode === undefined ? {} : { barcode: input.barcode }),
    ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
    ...(input.trackInventory === undefined ? {} : { trackInventory: input.trackInventory }),
    ...(input.reorderLevel === undefined
      ? {}
      : {
          reorderLevel: input.reorderLevel === null ? null : Quantity.of(input.reorderLevel, unit),
        }),
  };
  if (draft.reorderLevel?.isNegative()) {
    return err(CommonErrors.ValidationFailed({ field: 'reorderLevel', reason: 'negative' }));
  }
  return ok(draft);
}

export function toVariantDrafts(
  inputs: readonly Parsed<typeof VariantInputSchema>[],
  unit: UnitCode,
): Result<VariantDraft[]> {
  const drafts: VariantDraft[] = [];
  for (const input of inputs) {
    const draft = toVariantDraft(input, unit);
    if (!draft.ok) return draft;
    drafts.push(draft.value);
  }
  return ok(drafts);
}

export function toMediaDrafts(inputs: readonly Parsed<typeof MediaInputSchema>[]): MediaDraft[] {
  return inputs.map((input) => ({
    fileId: asId(input.fileId),
    kind: input.kind,
    ...(input.altText === undefined ? {} : { altText: input.altText }),
    ...(input.isPrimary === undefined ? {} : { isPrimary: input.isPrimary }),
  }));
}

export function toDetails(input: Parsed<typeof ProductInputSchema>, slug: string): ProductDetails {
  return {
    type: input.type,
    name: input.name,
    slug,
    description: input.description,
    categoryId: input.categoryId === null ? null : asId(input.categoryId),
    tags: input.tags,
    tax: toTax(input.tax),
    unit: input.unit,
    attributes: input.attributes,
  };
}

/**
 * Picks the slug: an explicit one must be free, a derived one gets a numeric suffix until it is.
 * Bounded by `maxSlugAttempts` so a pathological catalog cannot loop forever.
 */
export async function chooseSlug(
  exists: (slug: string) => AsyncResult<boolean>,
  explicit: string | undefined,
  name: string,
  taken: (slug: string) => Result<never>,
): AsyncResult<string> {
  if (explicit !== undefined) {
    const found = await exists(explicit);
    if (!found.ok) return found;
    return found.value ? taken(explicit) : ok(explicit);
  }
  const base = slugify(name);
  for (let attempt = 1; attempt <= CATALOG_LIMITS.maxSlugAttempts; attempt += 1) {
    const candidate = slugCandidate(base, attempt);
    const found = await exists(candidate);
    if (!found.ok) return found;
    if (!found.value) return ok(candidate);
  }
  return taken(base);
}
