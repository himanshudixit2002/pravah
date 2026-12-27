import { type ProductVariantView } from './types';

/**
 * Variant selection on the product page: option groups (Size: S, M, L; Colour: Red, Blue) derived
 * from the published variants, the variant matching a selection, and which values still lead to a
 * real variant given the other choices (so impossible combinations can be shown as unavailable).
 */
export interface OptionGroup {
  readonly name: string;
  readonly values: readonly string[];
}

export type Selection = Readonly<Record<string, string>>;

export function optionGroups(variants: readonly ProductVariantView[]): OptionGroup[] {
  const groups = new Map<string, string[]>();
  for (const variant of variants) {
    for (const [name, value] of Object.entries(variant.options)) {
      const values = groups.get(name) ?? [];
      if (!values.includes(value)) values.push(value);
      groups.set(name, values);
    }
  }
  return [...groups.entries()].map(([name, values]) => ({ name, values }));
}

/** The default variant's options, else the first variant's, as the starting selection. */
export function initialSelection(variants: readonly ProductVariantView[]): Selection {
  const start = variants.find((variant) => variant.isDefault) ?? variants[0];
  return start ? { ...start.options } : {};
}

function matches(variant: ProductVariantView, selection: Selection): boolean {
  return Object.entries(selection).every(([name, value]) => variant.options[name] === value);
}

/** The variant whose options equal the selection on every group, or `null`. */
export function findVariant(variants: readonly ProductVariantView[], selection: Selection): ProductVariantView | null {
  const groups = optionGroups(variants);
  if (groups.some((group) => selection[group.name] === undefined)) return null;
  return variants.find((variant) => matches(variant, selection)) ?? null;
}

/** Whether choosing `value` for `group` (keeping the other choices) names an existing variant. */
export function isAvailable(
  variants: readonly ProductVariantView[],
  selection: Selection,
  group: string,
  value: string,
): boolean {
  const next = { ...selection, [group]: value };
  return variants.some((variant) => matches(variant, next));
}

/** "Large · Red" for the cart and enquiry messages; `null` when the product has no options. */
export function variantLabel(variant: ProductVariantView | null): string | null {
  if (!variant) return null;
  if (variant.name) return variant.name;
  const values = Object.values(variant.options);
  return values.length > 0 ? values.join(' · ') : null;
}
