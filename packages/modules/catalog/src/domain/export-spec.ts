import { formatUnscaled } from '@pravah/kernel';
import {
  CATEGORY_TRAIL_SEPARATOR,
  LIST_SEPARATOR,
  formatOptions,
  type ImportColumn,
} from './import-spec';
import { type ProductProps } from './product';

export type ExportRow = Readonly<Record<ImportColumn, string>>;

/** Basis points as a percent string without trailing zeros: 500 -> "5", 25 -> "0.25". */
export function basisPointsToPercent(basisPoints: number): string {
  return formatUnscaled(BigInt(basisPoints), 2).replace(/\.?0+$/, '');
}

/**
 * One export row per active variant, in the import column contract, so an export can be edited
 * and re-imported. `product_ref` is the product slug: stable, readable and unique per organization.
 */
export function toExportRows(
  product: ProductProps,
  categoryPath: readonly string[] | null,
): ExportRow[] {
  return product.variants
    .filter((v) => v.isActive)
    .map((variant) => ({
      sku: variant.sku ?? '',
      name: product.name,
      product_ref: product.slug,
      type: product.type,
      unit: product.unit,
      category: categoryPath === null ? '' : categoryPath.join(` ${CATEGORY_TRAIL_SEPARATOR} `),
      hsn_sac: product.tax.hsnSac ?? '',
      tax_rate: basisPointsToPercent(product.tax.taxRateBasisPoints),
      cess: basisPointsToPercent(product.tax.cessBasisPoints),
      tax_inclusive: product.tax.isTaxInclusive ? 'yes' : 'no',
      mrp: variant.pricing.mrp?.toMajorString() ?? '',
      selling_price: variant.pricing.selling.toMajorString(),
      cost_price: variant.pricing.cost?.toMajorString() ?? '',
      currency: variant.pricing.currency,
      barcode: variant.barcode ?? '',
      tags: product.tags.join(LIST_SEPARATOR),
      description: product.description ?? '',
      track_inventory: variant.trackInventory ? 'yes' : 'no',
      reorder_level: variant.reorderLevel?.toDecimalString() ?? '',
      options: product.hasVariants ? formatOptions(variant.options, product.optionAxes) : '',
      variant_name: variant.name ?? '',
      status: product.status === 'active' ? 'active' : 'draft',
    }));
}
