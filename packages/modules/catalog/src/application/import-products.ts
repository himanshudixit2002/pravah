import {
  ensureRemaining,
  err,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { requireMember } from './access';
import { PERMISSIONS, PRODUCTS_LIMIT, type CatalogDeps } from './deps';
import { parseInput } from './validate';
import {
  ImportProductsInputSchema,
  type ImportPreviewDto,
  type ImportProductsInput,
  type ImportRowResultDto,
} from '../contracts/bulk';
import {
  CATEGORY_NAME_PATH_SEPARATOR,
  categoryNamePath,
  type CategoryProps,
} from '../domain/category';
import { CatalogErrors } from '../domain/errors';
import {
  IMPORT_COLUMNS,
  groupImportRows,
  parseImportRecord,
  type ImportIssue,
  type ImportProductGroup,
  type ImportRow,
  type ImportRowResult,
} from '../domain/import-spec';
import { type ImportMode } from '../domain/types';

/** Data rows start on line 2; line 1 is the header. */
const FIRST_DATA_ROW = 2;

interface Prepared {
  readonly totalRows: number;
  readonly groups: ImportProductGroup[];
  readonly errorRows: ImportRowResultDto[];
}

/**
 * Bulk import with a validation preview. Every row is validated (the matrix in `parseImportRecord`),
 * rows are grouped into products by `product_ref`, duplicates by SKU are dropped, and categories are
 * matched by their name trail. `preview` reports what would happen; `commit` refuses while any row
 * has errors, checks the `products` limit for the rows it would create, then writes.
 */
export class ImportProductsUseCase {
  constructor(
    private readonly deps: Pick<CatalogDeps, 'products' | 'categories' | 'codec' | 'entitlements'>,
  ) {}

  async execute(input: ImportProductsInput, ctx: ActorContext): AsyncResult<ImportPreviewDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(ImportProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    const prepared = await this.prepare(organizationId, parsed.value.content, parsed.value.format);
    if (!prepared.ok) return prepared;
    const { totalRows, groups, errorRows } = prepared.value;
    const options = {
      actorId: ctx.actorId,
      now: ctx.clock.now(),
      correlationId: ctx.correlationId,
    };
    if (parsed.value.mode === 'commit' && errorRows.length > 0) {
      return err(CatalogErrors.ImportInvalid({ errors: errorRows.length, rows: errorRows }));
    }
    if (parsed.value.mode === 'commit') {
      const preview = await this.deps.products.importProducts(
        organizationId,
        groups,
        'preview',
        options,
      );
      if (!preview.ok) return preview;
      // New variants on existing products carry that product's id; only whole new products count.
      const groupOfRow = new Map(
        groups.flatMap((g) => g.variants.map((v) => [v.rowNumber, g.ref] as const)),
      );
      const newProducts = new Set(
        preview.value
          .filter((r) => r.action === 'create' && r.productId === null)
          .map((r) => groupOfRow.get(r.rowNumber) ?? `row-${r.rowNumber}`),
      ).size;
      const limit = await ensureRemaining(
        this.deps.entitlements,
        organizationId,
        PRODUCTS_LIMIT,
        newProducts,
      );
      if (!limit.ok) return limit;
    }
    const results = await this.deps.products.importProducts(
      organizationId,
      groups,
      parsed.value.mode,
      options,
    );
    if (!results.ok) return results;
    return ok(
      buildPreview(parsed.value.mode, totalRows, [...results.value.map(toRowDto), ...errorRows]),
    );
  }

  private async prepare(
    organizationId: OrganizationId,
    content: string,
    format: 'csv' | 'xlsx',
  ): AsyncResult<Prepared> {
    const sheet = this.deps.codec.parse(content, format);
    if (!sheet.ok) return sheet;
    if (sheet.value.rows.length > MAX_ROWS) {
      return err(CatalogErrors.ImportTooLarge({ rows: sheet.value.rows.length, max: MAX_ROWS }));
    }
    const issues: ImportIssue[] = [];
    const rows: ImportRow[] = [];
    sheet.value.rows.forEach((cells, index) => {
      const record = parseImportRecord(cells, index + FIRST_DATA_ROW);
      issues.push(...record.issues);
      if (record.row !== null) rows.push(record.row);
    });
    const grouped = groupImportRows(rows);
    issues.push(...grouped.issues);
    const categories = await this.deps.categories.listAll(organizationId);
    if (!categories.ok) return categories;
    const groups: ImportProductGroup[] = [];
    const trails = trailIndex(categories.value);
    for (const group of grouped.groups) {
      if (group.categoryTrail === null) {
        groups.push(group);
        continue;
      }
      const categoryId = trails.get(
        group.categoryTrail.map((p) => p.toLowerCase()).join(CATEGORY_NAME_PATH_SEPARATOR),
      );
      if (categoryId === undefined) {
        for (const variant of group.variants) {
          issues.push({
            rowNumber: variant.rowNumber,
            column: 'category',
            code: 'UNKNOWN_CATEGORY',
            message: `category "${group.categoryTrail.join(' > ')}" does not exist`,
          });
        }
        continue;
      }
      groups.push({ ...group, categoryId });
    }
    return ok({ totalRows: sheet.value.rows.length, groups, errorRows: errorRowsOf(issues, rows) });
  }
}

const MAX_ROWS = 2000;

/** Lower-cased "food > tea" trails to category ids. */
function trailIndex(categories: readonly CategoryProps[]): Map<string, CategoryProps['id']> {
  const byId = new Map(categories.map((c) => [c.id as string, c]));
  const index = new Map<string, CategoryProps['id']>();
  for (const category of categories) {
    const trail = categoryNamePath(category.id, byId);
    if (trail !== null) index.set(trail.toLowerCase(), category.id);
  }
  return index;
}

function errorRowsOf(
  issues: readonly ImportIssue[],
  rows: readonly ImportRow[],
): ImportRowResultDto[] {
  const skus = new Map(rows.map((r) => [r.rowNumber, r.sku]));
  const byRow = new Map<number, ImportIssue[]>();
  for (const issue of issues)
    byRow.set(issue.rowNumber, [...(byRow.get(issue.rowNumber) ?? []), issue]);
  return [...byRow.entries()].map(([rowNumber, rowIssues]) => ({
    rowNumber,
    sku: skus.get(rowNumber) ?? null,
    action: 'error',
    productId: null,
    variantId: null,
    issues: rowIssues.map((i) => ({ ...i })),
  }));
}

function toRowDto(result: ImportRowResult): ImportRowResultDto {
  return {
    rowNumber: result.rowNumber,
    sku: result.sku,
    action: result.action,
    productId: result.productId,
    variantId: result.variantId,
    issues: result.issues.map((i) => ({ ...i })),
  };
}

function buildPreview(
  mode: ImportMode,
  totalRows: number,
  rows: ImportRowResultDto[],
): ImportPreviewDto {
  const sorted = [...rows].sort((a, b) => a.rowNumber - b.rowNumber);
  return {
    mode,
    totalRows,
    creates: sorted.filter((r) => r.action === 'create').length,
    updates: sorted.filter((r) => r.action === 'update').length,
    errors: sorted.filter((r) => r.action === 'error').length,
    committed: mode === 'commit',
    rows: sorted,
    columns: IMPORT_COLUMNS.map((c) => ({
      key: c.key,
      required: c.required,
      description: c.description,
    })),
  };
}
