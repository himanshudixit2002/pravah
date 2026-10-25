import { err, ok, type Quantity, type Result } from '@pravah/kernel';
import { CatalogErrors } from './errors';
import { validatePricing, type Pricing } from './pricing';
import {
  CATALOG_LIMITS,
  OPTION_NAME_MAX_LENGTH,
  OPTION_VALUE_MAX_LENGTH,
  type VariantId,
} from './types';

/** One axis of variation ("Size" with values S, M, L). A product has at most three. */
export interface OptionAxis {
  readonly name: string;
  readonly values: readonly string[];
}

export type VariantOptions = Readonly<Record<string, string>>;

export interface VariantProps {
  readonly id: VariantId;
  /** Null for the default variant of a product without options. */
  readonly name: string | null;
  readonly options: VariantOptions;
  readonly sku: string | null;
  readonly barcode: string | null;
  readonly pricing: Pricing;
  readonly isDefault: boolean;
  /** Retired variants stay for history (documents reference them) but cannot be sold or found. */
  readonly isActive: boolean;
  readonly trackInventory: boolean;
  readonly reorderLevel: Quantity | null;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** What a caller supplies per variant; `id` re-identifies an existing variant. */
export interface VariantDraft {
  readonly id?: VariantId | undefined;
  readonly name?: string | null | undefined;
  readonly options?: VariantOptions | undefined;
  readonly sku?: string | null | undefined;
  readonly barcode?: string | null | undefined;
  readonly pricing: Pricing;
  readonly isDefault?: boolean | undefined;
  readonly trackInventory?: boolean | undefined;
  readonly reorderLevel?: Quantity | null | undefined;
}

const fold = (value: string): string => value.trim().toLowerCase();

export function validateOptionAxes(axes: readonly OptionAxis[]): Result<OptionAxis[]> {
  if (axes.length === 0 || axes.length > CATALOG_LIMITS.maxOptionAxes) {
    return err(
      CatalogErrors.InvalidOptions({ reason: 'between 1 and 3 axes', count: axes.length }),
    );
  }
  const names = new Set<string>();
  const out: OptionAxis[] = [];
  for (const axis of axes) {
    const name = axis.name.trim();
    if (name.length === 0 || name.length > OPTION_NAME_MAX_LENGTH || names.has(fold(name))) {
      return err(CatalogErrors.InvalidOptions({ reason: 'axis name', name: axis.name }));
    }
    names.add(fold(name));
    const seen = new Set<string>();
    const values: string[] = [];
    for (const raw of axis.values) {
      const value = raw.trim();
      if (value.length === 0 || value.length > OPTION_VALUE_MAX_LENGTH || seen.has(fold(value))) {
        return err(CatalogErrors.InvalidOptions({ reason: 'axis value', axis: name, value: raw }));
      }
      seen.add(fold(value));
      values.push(value);
    }
    if (values.length === 0 || values.length > CATALOG_LIMITS.maxOptionValues) {
      return err(CatalogErrors.InvalidOptions({ reason: 'axis values', axis: name }));
    }
    out.push({ name, values });
  }
  return ok(out);
}

/** Maps the supplied options onto the axes (names and values matched case-insensitively). */
export function normalizeOptions(
  options: VariantOptions,
  axes: readonly OptionAxis[],
): Result<VariantOptions> {
  const supplied = new Map(Object.entries(options).map(([k, v]) => [fold(k), v]));
  if (supplied.size !== axes.length) {
    return err(CatalogErrors.InvalidOptions({ reason: 'every axis needs a value', options }));
  }
  const out: Record<string, string> = {};
  for (const axis of axes) {
    const raw = supplied.get(fold(axis.name));
    const canonical =
      raw === undefined ? undefined : axis.values.find((v) => fold(v) === fold(raw));
    if (canonical === undefined) {
      return err(CatalogErrors.InvalidOptions({ reason: 'unknown value', axis: axis.name, raw }));
    }
    out[axis.name] = canonical;
  }
  return ok(out);
}

export function optionsKey(options: VariantOptions, axes: readonly OptionAxis[]): string {
  return axes.map((axis) => fold(options[axis.name] ?? '')).join('\u0000');
}

export function variantNameFromOptions(
  options: VariantOptions,
  axes: readonly OptionAxis[],
): string {
  return axes.map((axis) => options[axis.name] ?? '').join(' / ');
}

export function normalizeSku(sku: string | null | undefined): string | null {
  const value = sku?.trim().toUpperCase() ?? '';
  return value.length === 0 ? null : value;
}

export function normalizeBarcode(barcode: string | null | undefined): string | null {
  const value = barcode?.trim() ?? '';
  return value.length === 0 ? null : value;
}

export interface BuildVariantsInput {
  readonly hasVariants: boolean;
  readonly optionAxes: readonly OptionAxis[];
  readonly drafts: readonly VariantDraft[];
  readonly existing: readonly VariantProps[];
  readonly newId: () => VariantId;
  readonly now: Date;
}

/**
 * Builds the full variant list of a product from drafts: a product without options has exactly one
 * default variant; with options every active variant covers every axis with a unique combination,
 * SKUs and barcodes are unique within the product, exactly one active variant is the default, and
 * existing variants missing from the drafts are retired rather than lost.
 */
export function buildVariants(
  input: BuildVariantsInput,
): Result<{ axes: OptionAxis[]; variants: VariantProps[] }> {
  if (input.drafts.length === 0) return err(CatalogErrors.NoVariants());
  if (input.drafts.length > CATALOG_LIMITS.maxVariants) {
    return err(CatalogErrors.TooManyVariants({ max: CATALOG_LIMITS.maxVariants }));
  }
  let axes: OptionAxis[] = [];
  if (input.hasVariants) {
    const validated = validateOptionAxes(input.optionAxes);
    if (!validated.ok) return validated;
    axes = validated.value;
  } else if (input.drafts.length !== 1) {
    return err(
      CatalogErrors.InvalidOptions({ reason: 'a product without options has one variant' }),
    );
  }
  const byId = new Map(input.existing.map((v) => [v.id, v]));
  const keys = new Set<string>();
  const skus = new Set<string>();
  const barcodes = new Set<string>();
  const draftIds = new Set<string>();
  const built: VariantProps[] = [];
  let defaults = 0;
  for (const draft of input.drafts) {
    const existing = draft.id === undefined ? undefined : byId.get(draft.id);
    if (draft.id !== undefined && existing === undefined) {
      return err(CatalogErrors.VariantNotFound({ variantId: draft.id }));
    }
    if (draft.id !== undefined) {
      // two drafts for one stored variant would persist as one row in SQL but two in memory
      if (draftIds.has(draft.id))
        return err(CatalogErrors.DuplicateVariant({ variantId: draft.id }));
      draftIds.add(draft.id);
    }
    const options = input.hasVariants ? normalizeOptions(draft.options ?? {}, axes) : ok({});
    if (!options.ok) return options;
    const key = optionsKey(options.value, axes);
    if (input.hasVariants && keys.has(key)) {
      return err(CatalogErrors.DuplicateVariant({ options: options.value }));
    }
    keys.add(key);
    const pricing = validatePricing(draft.pricing);
    if (!pricing.ok) return pricing;
    const sku = normalizeSku(draft.sku);
    if (sku !== null) {
      if (sku.length > CATALOG_LIMITS.maxSkuLength || skus.has(sku)) {
        return err(CatalogErrors.SkuTaken({ sku }));
      }
      skus.add(sku);
    }
    const barcode = normalizeBarcode(draft.barcode);
    if (barcode !== null) {
      if (barcode.length > CATALOG_LIMITS.maxBarcodeLength || barcodes.has(barcode)) {
        return err(CatalogErrors.BarcodeTaken({ barcode }));
      }
      barcodes.add(barcode);
    }
    if (draft.isDefault === true) defaults += 1;
    const name = input.hasVariants
      ? (draft.name?.trim() ?? '') || variantNameFromOptions(options.value, axes)
      : null;
    built.push({
      id: existing?.id ?? draft.id ?? input.newId(),
      name,
      options: options.value,
      sku,
      barcode,
      pricing: pricing.value,
      isDefault: draft.isDefault === true,
      isActive: true,
      trackInventory: draft.trackInventory ?? existing?.trackInventory ?? true,
      reorderLevel:
        draft.reorderLevel === undefined ? (existing?.reorderLevel ?? null) : draft.reorderLevel,
      version: existing?.version ?? 1,
      createdAt: existing?.createdAt ?? input.now,
      updatedAt: input.now,
    });
  }
  if (defaults > 1) return err(CatalogErrors.DefaultVariantMissing({ defaults }));
  const first = built[0];
  if (defaults === 0 && first !== undefined) built[0] = { ...first, isDefault: true };
  const kept = new Set(built.map((v) => v.id));
  for (const old of input.existing) {
    if (!kept.has(old.id)) {
      built.push({ ...old, isActive: false, isDefault: false, updatedAt: input.now });
    }
  }
  return ok({ axes, variants: orderVariants(built, axes) });
}

type Orderable = Pick<VariantProps, 'id' | 'isActive' | 'options' | 'createdAt'>;

function axisRank(variant: Orderable, axes: readonly OptionAxis[]): number[] {
  return axes.map((axis) => {
    const value = variant.options[axis.name];
    const index = value === undefined ? -1 : axis.values.findIndex((v) => fold(v) === fold(value));
    return index === -1 ? axis.values.length : index;
  });
}

/**
 * The canonical order of a product's variants, shared by both adapters: active variants by the
 * position of their option values on the axes (axis by axis), retired ones after them; ties by
 * creation time and id. Rows written in one transaction share `created_at`, so ordering by time
 * alone would reshuffle a product's variants on every reload.
 */
export function orderVariants<V extends Orderable>(
  variants: readonly V[],
  axes: readonly OptionAxis[],
): V[] {
  const ranked = variants.map((variant) => ({ variant, rank: axisRank(variant, axes) }));
  ranked.sort((a, b) => {
    if (a.variant.isActive !== b.variant.isActive) return a.variant.isActive ? -1 : 1;
    if (a.variant.isActive) {
      for (let i = 0; i < a.rank.length; i += 1) {
        const diff = (a.rank[i] ?? 0) - (b.rank[i] ?? 0);
        if (diff !== 0) return diff;
      }
    }
    const byTime = a.variant.createdAt.getTime() - b.variant.createdAt.getTime();
    if (byTime !== 0) return byTime;
    return a.variant.id < b.variant.id ? -1 : a.variant.id > b.variant.id ? 1 : 0;
  });
  return ranked.map((entry) => entry.variant);
}

export function activeVariants(variants: readonly VariantProps[]): VariantProps[] {
  return variants.filter((v) => v.isActive);
}

export function defaultVariant(variants: readonly VariantProps[]): VariantProps | null {
  return variants.find((v) => v.isActive && v.isDefault) ?? null;
}
