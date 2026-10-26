import {
  Money,
  Percentage,
  Quantity,
  isUnitCode,
  parseDecimal,
  type UnitCode,
} from '@pravah/kernel';
import { MAX_PRICE_MINOR_UNITS, type Pricing } from './pricing';
import { validateTags } from './product-details';
import { isValidHsnSac, type TaxProfile } from './tax';
import {
  CATALOG_LIMITS,
  MAX_BASIS_POINTS,
  PRODUCT_TYPES,
  type CategoryId,
  type ProductId,
  type ProductType,
  type VariantId,
} from './types';
import {
  normalizeBarcode,
  normalizeOptions,
  normalizeSku,
  optionsKey,
  validateOptionAxes,
  type OptionAxis,
  type VariantOptions,
} from './variant';

/**
 * The CSV contract for bulk import and export. One row is one variant; rows that share a
 * `product_ref` form one product whose option axes are derived from their `options` columns.
 * Column order is the export order; unknown columns are ignored on import.
 */
export const IMPORT_COLUMNS = [
  { key: 'sku', required: true, description: 'Unique stock keeping unit per organization' },
  { key: 'name', required: true, description: 'Product name' },
  {
    key: 'product_ref',
    required: false,
    description: 'Groups variant rows into one product (defaults to the SKU)',
  },
  { key: 'type', required: false, description: 'product (default) or service' },
  { key: 'unit', required: false, description: 'Unit code such as pcs, kg, l (default pcs)' },
  { key: 'category', required: false, description: 'Category trail, for example "Food > Snacks"' },
  { key: 'hsn_sac', required: false, description: 'HSN (4/6/8 digits) or SAC (6 digits) code' },
  { key: 'tax_rate', required: false, description: 'GST rate in percent, for example 18' },
  { key: 'cess', required: false, description: 'Compensation cess in percent' },
  { key: 'tax_inclusive', required: false, description: 'yes when selling_price includes tax' },
  { key: 'mrp', required: false, description: 'Maximum retail price in major units' },
  { key: 'selling_price', required: true, description: 'Selling price in major units' },
  { key: 'cost_price', required: false, description: 'Purchase cost in major units' },
  { key: 'currency', required: false, description: 'ISO 4217 code (default INR)' },
  { key: 'barcode', required: false, description: 'EAN/UPC or any scannable code' },
  { key: 'tags', required: false, description: 'Tags separated by |' },
  { key: 'description', required: false, description: 'Rich description (plain text or markdown)' },
  { key: 'track_inventory', required: false, description: 'yes (default) or no' },
  { key: 'reorder_level', required: false, description: 'Low-stock threshold in the product unit' },
  {
    key: 'options',
    required: false,
    description: 'Variant options, for example "Size=M|Color=Red"',
  },
  {
    key: 'variant_name',
    required: false,
    description: 'Display name of the variant (derived from options when empty)',
  },
  { key: 'status', required: false, description: 'active (default) or draft' },
] as const;

export type ImportColumn = (typeof IMPORT_COLUMNS)[number]['key'];
export const IMPORT_COLUMN_KEYS: readonly ImportColumn[] = IMPORT_COLUMNS.map((c) => c.key);
export const LIST_SEPARATOR = '|';
export const CATEGORY_TRAIL_SEPARATOR = '>';

export interface ImportIssue {
  readonly rowNumber: number;
  readonly column: string | null;
  readonly code: string;
  readonly message: string;
}

export interface ImportVariant {
  readonly rowNumber: number;
  readonly sku: string;
  readonly barcode: string | null;
  readonly name: string | null;
  readonly options: VariantOptions;
  readonly pricing: Pricing;
  readonly trackInventory: boolean;
  readonly reorderLevel: Quantity | null;
}

/** One parsed, valid CSV row (a variant plus the product fields it repeats). */
export interface ImportRow extends ImportVariant {
  readonly productRef: string;
  readonly productName: string;
  readonly type: ProductType;
  readonly unit: UnitCode;
  readonly categoryTrail: readonly string[] | null;
  readonly description: string | null;
  readonly tags: readonly string[];
  readonly tax: TaxProfile;
  readonly status: 'draft' | 'active';
}

/** Rows merged into one product, ready for the repository (category resolved by the use case). */
export interface ImportProductGroup {
  readonly ref: string;
  readonly rowNumbers: readonly number[];
  readonly name: string;
  readonly type: ProductType;
  readonly unit: UnitCode;
  readonly description: string | null;
  readonly tags: readonly string[];
  readonly tax: TaxProfile;
  readonly status: 'draft' | 'active';
  readonly categoryTrail: readonly string[] | null;
  readonly categoryId: CategoryId | null;
  readonly hasVariants: boolean;
  readonly optionAxes: readonly OptionAxis[];
  readonly variants: readonly ImportVariant[];
}

export type ImportAction = 'create' | 'update' | 'error';

export interface ImportRowResult {
  readonly rowNumber: number;
  readonly sku: string | null;
  readonly action: ImportAction;
  readonly productId: ProductId | null;
  readonly variantId: VariantId | null;
  readonly issues: readonly ImportIssue[];
}

type Cells = Readonly<Record<string, string>>;

const TRUE_WORDS = new Set(['yes', 'y', 'true', '1']);
const FALSE_WORDS = new Set(['no', 'n', 'false', '0']);

function cell(cells: Cells, column: ImportColumn): string {
  return (cells[column] ?? '').trim();
}

function parseBoolean(value: string, fallback: boolean): boolean | null {
  if (value.length === 0) return fallback;
  const word = value.toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  return null;
}

function parseMoney(value: string, currency: string): Money | null {
  if (parseDecimal(value) === null) return null;
  try {
    return Money.fromMajor(value, currency);
  } catch {
    return null;
  }
}

function parsePercentBasisPoints(value: string): number | null {
  if (value.length === 0) return 0;
  if (parseDecimal(value) === null) return null;
  try {
    const bp = Number(Percentage.of(value).basisPoints);
    return bp < 0 || bp > MAX_BASIS_POINTS ? null : bp;
  } catch {
    return null;
  }
}

/** "Size=M|Color=Red" -> { Size: "M", Color: "Red" }; null when malformed. */
export function parseOptions(value: string): VariantOptions | null {
  if (value.length === 0) return {};
  const out: Record<string, string> = {};
  for (const pair of value.split(LIST_SEPARATOR)) {
    const eq = pair.indexOf('=');
    if (eq <= 0) return null;
    const key = pair.slice(0, eq).trim();
    const val = pair.slice(eq + 1).trim();
    if (key.length === 0 || val.length === 0 || key in out) return null;
    out[key] = val;
  }
  return out;
}

export function formatOptions(options: VariantOptions, axes: readonly OptionAxis[]): string {
  return axes.map((axis) => `${axis.name}=${options[axis.name] ?? ''}`).join(LIST_SEPARATOR);
}

export function parseCategoryTrail(value: string): string[] | null {
  if (value.length === 0) return null;
  const parts = value
    .split(CATEGORY_TRAIL_SEPARATOR)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length === 0 ? null : parts;
}

/** Parses one record of header-keyed cells; every problem is reported, nothing throws. */
export function parseImportRecord(
  cells: Cells,
  rowNumber: number,
): { row: ImportRow | null; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const fail = (column: string | null, code: string, message: string) => {
    issues.push({ rowNumber, column, code, message });
  };
  const sku = normalizeSku(cell(cells, 'sku'));
  if (sku === null) fail('sku', 'MISSING_REQUIRED', 'sku is required');
  else if (sku.length > CATALOG_LIMITS.maxSkuLength) fail('sku', 'INVALID_SKU', 'sku is too long');
  const name = cell(cells, 'name').replace(/\s+/g, ' ');
  if (name.length === 0) fail('name', 'MISSING_REQUIRED', 'name is required');
  else if (name.length > CATALOG_LIMITS.maxNameLength)
    fail('name', 'INVALID_NAME', 'name is too long');
  const typeText = cell(cells, 'type').toLowerCase() || 'product';
  const type = (PRODUCT_TYPES as readonly string[]).includes(typeText)
    ? (typeText as ProductType)
    : null;
  if (type === null) fail('type', 'INVALID_TYPE', 'type must be product or service');
  const unitText = cell(cells, 'unit').toLowerCase() || 'pcs';
  const unit = isUnitCode(unitText) ? unitText : null;
  if (unit === null) fail('unit', 'INVALID_UNIT', `unknown unit ${unitText}`);
  const hsnText = cell(cells, 'hsn_sac');
  if (hsnText.length > 0 && type !== null && !isValidHsnSac(hsnText, type)) {
    fail('hsn_sac', 'INVALID_TAX', 'hsn_sac is not a valid HSN/SAC code');
  }
  const taxRate = parsePercentBasisPoints(cell(cells, 'tax_rate'));
  if (taxRate === null) fail('tax_rate', 'INVALID_PERCENT', 'tax_rate must be a percentage');
  const cess = parsePercentBasisPoints(cell(cells, 'cess'));
  if (cess === null) fail('cess', 'INVALID_PERCENT', 'cess must be a percentage');
  const taxInclusive = parseBoolean(cell(cells, 'tax_inclusive'), false);
  if (taxInclusive === null)
    fail('tax_inclusive', 'INVALID_BOOLEAN', 'tax_inclusive must be yes or no');
  const currency = (cell(cells, 'currency') || 'INR').toUpperCase();
  const mrpText = cell(cells, 'mrp');
  const mrp = mrpText.length === 0 ? null : parseMoney(mrpText, currency);
  if (mrpText.length > 0 && mrp === null) fail('mrp', 'INVALID_NUMBER', 'mrp must be a number');
  const sellingText = cell(cells, 'selling_price');
  const selling = sellingText.length === 0 ? null : parseMoney(sellingText, currency);
  if (sellingText.length === 0)
    fail('selling_price', 'MISSING_REQUIRED', 'selling_price is required');
  else if (selling === null)
    fail('selling_price', 'INVALID_NUMBER', 'selling_price must be a number');
  const costText = cell(cells, 'cost_price');
  const cost = costText.length === 0 ? null : parseMoney(costText, currency);
  if (costText.length > 0 && cost === null)
    fail('cost_price', 'INVALID_NUMBER', 'cost_price must be a number');
  if (selling !== null && mrp !== null && selling.greaterThan(mrp)) {
    fail('selling_price', 'CATALOG_SELLING_ABOVE_MRP', 'selling_price cannot exceed mrp');
  }
  if (selling?.isNegative() || mrp?.isNegative() || cost?.isNegative()) {
    fail('selling_price', 'INVALID_PRICING', 'prices cannot be negative');
  }
  // the preview reports what validatePricing (and the SQL check) would refuse at commit
  for (const [column, price] of [
    ['mrp', mrp],
    ['selling_price', selling],
    ['cost_price', cost],
  ] as const) {
    if (price !== null && price.amount > MAX_PRICE_MINOR_UNITS) {
      fail(column, 'INVALID_PRICING', `${column} is too large`);
    }
  }
  const tags = validateTags(cell(cells, 'tags').split(LIST_SEPARATOR));
  if (!tags.ok) fail('tags', 'INVALID_TAGS', 'tags are invalid');
  const trackInventory = parseBoolean(cell(cells, 'track_inventory'), true);
  if (trackInventory === null)
    fail('track_inventory', 'INVALID_BOOLEAN', 'track_inventory must be yes or no');
  const reorderText = cell(cells, 'reorder_level');
  let reorderLevel: Quantity | null = null;
  if (reorderText.length > 0) {
    if (parseDecimal(reorderText) === null) {
      fail('reorder_level', 'INVALID_NUMBER', 'reorder_level must be a number');
    } else {
      // An invalid unit is already reported; 'pcs' keeps this check independent of it.
      reorderLevel = Quantity.of(reorderText, unit ?? 'pcs');
      if (reorderLevel.isNegative())
        fail('reorder_level', 'INVALID_NUMBER', 'reorder_level cannot be negative');
    }
  }
  const options = parseOptions(cell(cells, 'options'));
  if (options === null)
    fail('options', 'INVALID_OPTIONS', 'options must look like Size=M|Color=Red');
  const statusText = cell(cells, 'status').toLowerCase() || 'active';
  const status = statusText === 'active' || statusText === 'draft' ? statusText : null;
  if (status === null) fail('status', 'INVALID_STATUS', 'status must be active or draft');
  const description = cell(cells, 'description');
  if (description.length > CATALOG_LIMITS.maxDescriptionLength) {
    fail('description', 'INVALID_DESCRIPTION', 'description is too long');
  }
  if (
    issues.length > 0 ||
    sku === null ||
    type === null ||
    unit === null ||
    selling === null ||
    status === null
  ) {
    return { row: null, issues };
  }
  const row: ImportRow = {
    rowNumber,
    sku,
    barcode: normalizeBarcode(cell(cells, 'barcode')),
    name: cell(cells, 'variant_name') || null,
    options: options ?? {},
    pricing: { currency, mrp, selling, cost, wholesaleTiers: [] },
    trackInventory: trackInventory ?? true,
    reorderLevel,
    productRef: cell(cells, 'product_ref') || sku,
    productName: name,
    type,
    unit,
    categoryTrail: parseCategoryTrail(cell(cells, 'category')),
    description: description.length === 0 ? null : description,
    tags: tags.ok ? tags.value : [],
    tax: {
      hsnSac: hsnText.length === 0 ? null : hsnText,
      taxRateBasisPoints: taxRate ?? 0,
      cessBasisPoints: cess ?? 0,
      isTaxInclusive: taxInclusive ?? false,
    },
    status,
  };
  return { row, issues };
}

/**
 * Groups rows by `product_ref`, drops duplicate SKUs (first wins), derives option axes from the
 * options of each group and checks that multi-row groups describe real variants: every row names
 * one value of every axis (stored in the axis spelling) and no two rows share a combination, so the
 * preview reports what `buildVariants` and `app.catalog_check_variants` would refuse at commit.
 */
export function groupImportRows(rows: readonly ImportRow[]): {
  groups: ImportProductGroup[];
  issues: ImportIssue[];
} {
  const issues: ImportIssue[] = [];
  const seenSkus = new Set<string>();
  const byRef = new Map<string, ImportRow[]>();
  for (const row of rows) {
    if (seenSkus.has(row.sku)) {
      issues.push({
        rowNumber: row.rowNumber,
        column: 'sku',
        code: 'DUPLICATE_SKU',
        message: `sku ${row.sku} appears more than once in the file`,
      });
      continue;
    }
    seenSkus.add(row.sku);
    const list = byRef.get(row.productRef) ?? [];
    list.push(row);
    byRef.set(row.productRef, list);
  }
  const groups: ImportProductGroup[] = [];
  for (const [ref, members] of byRef) {
    const first = members[0];
    if (first === undefined) continue;
    const valid: ImportRow[] = [];
    for (const row of members) {
      if (
        row !== first &&
        (row.productName !== first.productName ||
          row.type !== first.type ||
          row.unit !== first.unit)
      ) {
        issues.push({
          rowNumber: row.rowNumber,
          column: 'product_ref',
          code: 'INCONSISTENT_GROUP',
          message: `rows of product ${ref} must share name, type and unit`,
        });
        continue;
      }
      valid.push(row);
    }
    const hasVariants = valid.length > 1 || Object.keys(first.options).length > 0;
    let axes: OptionAxis[] = [];
    if (hasVariants) {
      // Axis names and values are matched case-insensitively; the first spelling seen is kept.
      const axisValues = new Map<string, { name: string; values: string[] }>();
      let broken = false;
      for (const row of valid) {
        if (Object.keys(row.options).length === 0) {
          issues.push({
            rowNumber: row.rowNumber,
            column: 'options',
            code: 'OPTIONS_REQUIRED',
            message: `every row of product ${ref} needs options`,
          });
          broken = true;
          continue;
        }
        for (const [axis, value] of Object.entries(row.options)) {
          const entry = axisValues.get(axis.toLowerCase()) ?? { name: axis, values: [] };
          if (!entry.values.some((v) => v.toLowerCase() === value.toLowerCase())) {
            entry.values.push(value);
          }
          axisValues.set(axis.toLowerCase(), entry);
        }
      }
      if (broken) continue;
      const validated = validateOptionAxes([...axisValues.values()]);
      if (!validated.ok) {
        issues.push({
          rowNumber: first.rowNumber,
          column: 'options',
          code: 'INVALID_OPTIONS',
          message: validated.error.message,
        });
        continue;
      }
      axes = validated.value;
    }
    const shaped = hasVariants ? shapedRows(valid, axes, ref, issues) : valid;
    if (shaped.length === 0) continue;
    groups.push({
      ref,
      rowNumbers: shaped.map((r) => r.rowNumber),
      name: first.productName,
      type: first.type,
      unit: first.unit,
      description: first.description,
      tags: first.tags,
      tax: first.tax,
      status: first.status,
      categoryTrail: first.categoryTrail,
      categoryId: null,
      hasVariants,
      optionAxes: axes,
      variants: shaped.map((row) => ({
        rowNumber: row.rowNumber,
        sku: row.sku,
        barcode: row.barcode,
        name: row.name,
        options: row.options,
        pricing: row.pricing,
        trackInventory: row.trackInventory,
        reorderLevel: row.reorderLevel,
      })),
    });
  }
  return { groups, issues };
}

/**
 * The rows of an option group in the axis spelling; a row missing an axis, or repeating the
 * combination of an earlier row (first wins, as for SKUs), is reported and dropped.
 */
function shapedRows(
  rows: readonly ImportRow[],
  axes: readonly OptionAxis[],
  ref: string,
  issues: ImportIssue[],
): ImportRow[] {
  const keys = new Set<string>();
  const out: ImportRow[] = [];
  for (const row of rows) {
    const options = normalizeOptions(row.options, axes);
    if (!options.ok) {
      issues.push({
        rowNumber: row.rowNumber,
        column: 'options',
        code: 'INVALID_OPTIONS',
        message: `every row of product ${ref} needs one value of every option`,
      });
      continue;
    }
    const key = optionsKey(options.value, axes);
    if (keys.has(key)) {
      issues.push({
        rowNumber: row.rowNumber,
        column: 'options',
        code: 'DUPLICATE_OPTIONS',
        message: `another row of product ${ref} has the same options`,
      });
      continue;
    }
    keys.add(key);
    out.push({ ...row, options: options.value });
  }
  return out;
}
