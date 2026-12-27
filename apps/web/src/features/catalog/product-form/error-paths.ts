import type { Path } from 'react-hook-form';
import type { ProductFormValues } from './form-model';

/**
 * Server field paths follow the catalog contracts (`product.variants.0.pricing.selling.amount`,
 * `details.tax.hsnSac`); the editor's fields are flatter (`variants.0.selling`, `hsnSac`). This
 * maps one onto the other so a server-side message lands on the input it is about.
 */
const REWRITES: readonly (readonly [RegExp, string])[] = [
  [/^(?:product|details|structure)\./, ''],
  [/^tax\.(hsnSac|taxRateBasisPoints|cessBasisPoints|isTaxInclusive)$/, '$1'],
  [/^variants\.(\d+)\.pricing\.(mrp|selling|cost)(?:\..*)?$/, 'variants.$1.$2'],
  [/^variants\.(\d+)\.pricing\.wholesaleTiers\.(\d+)\.price(?:\..*)?$/, 'variants.$1.tiers.$2.price'],
  [/^variants\.(\d+)\.pricing\.wholesaleTiers\.(\d+)\.minQuantity$/, 'variants.$1.tiers.$2.minQuantity'],
  [/^variants\.(\d+)\.pricing(?:\..*)?$/, 'variants.$1.selling'],
  [/^variants\.(\d+)\.options(?:\..*)?$/, 'optionAxes'],
  [/^media(?:\..*)?$/, 'media'],
  [/^attributes\..*$/, 'attributes'],
];

/** Editor fields a server message may land on; anything else goes to the form root. */
export const PRODUCT_FORM_FIELDS = [
  'type',
  'name',
  'slug',
  'description',
  'status',
  'categoryId',
  'tags',
  'unit',
  'attributes',
  'hsnSac',
  'taxRateBasisPoints',
  'cessBasisPoints',
  'isTaxInclusive',
  'optionAxes',
  'variants',
  'media',
] as const;

/** A path on the editor (`name`, `variants.2.sku`): one of its fields or nested below one. */
export function isProductFormPath(path: string): path is Path<ProductFormValues> {
  return PRODUCT_FORM_FIELDS.some((field) => path === field || path.startsWith(`${field}.`));
}

export function formPathFor(serverPath: string): string | null {
  let path = serverPath;
  for (const [pattern, replacement] of REWRITES) path = path.replace(pattern, replacement);
  return path === '' ? null : path;
}
