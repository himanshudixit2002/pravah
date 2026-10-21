import {
  MAX_PAGE_SIZE,
  asId,
  ok,
  type ActorContext,
  type AsyncResult,
  type OrganizationId,
} from '@pravah/kernel';
import { requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { parseInput } from './validate';
import {
  ExportProductsInputSchema,
  type ExportProductsInput,
  type ExportProductsOutput,
} from '../contracts/bulk';
import { CATEGORY_PATH_SEPARATOR, type CategoryProps } from '../domain/category';
import { toExportRows, type ExportRow } from '../domain/export-spec';
import { IMPORT_COLUMN_KEYS } from '../domain/import-spec';
import { type ProductFilter } from '../domain/ports';
import { type Product } from '../domain/product';

const CONTENT_TYPES = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

/**
 * Exports products (one row per active variant) in the import column contract, so the file can be
 * edited and re-imported. Pages through the repository so large catalogs never load at once.
 */
export class ExportProductsUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'categories' | 'codec'>) {}

  async execute(input: ExportProductsInput, ctx: ActorContext): AsyncResult<ExportProductsOutput> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(ExportProductsInputSchema, input);
    if (!parsed.ok) return parsed;
    const categories = await this.deps.categories.listAll(organizationId);
    if (!categories.ok) return categories;
    const byId = new Map(categories.value.map((c) => [c.id as string, c]));
    const products = await this.collect(organizationId, toFilter(parsed.value.filter));
    if (!products.ok) return products;
    const rows: ExportRow[] = [];
    for (const product of products.value) {
      const props = product.snapshot();
      rows.push(...toExportRows(props, trailOf(props.categoryId, byId)));
    }
    const content = this.deps.codec.serialize(IMPORT_COLUMN_KEYS, rows, parsed.value.format);
    if (!content.ok) return content;
    const stamp = ctx.clock.now().toISOString().slice(0, 10);
    return ok({
      format: parsed.value.format,
      filename: `products-${stamp}.${parsed.value.format}`,
      contentType: CONTENT_TYPES[parsed.value.format],
      content: content.value,
      rowCount: rows.length,
    });
  }

  private async collect(
    organizationId: OrganizationId,
    filter: ProductFilter,
  ): AsyncResult<Product[]> {
    const all: Product[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.deps.products.list({
        organizationId,
        filter,
        sort: 'name',
        page: cursor === undefined ? { limit: MAX_PAGE_SIZE } : { limit: MAX_PAGE_SIZE, cursor },
      });
      if (!page.ok) return page;
      all.push(...page.value.items);
      cursor = page.value.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return ok(all);
  }
}

export function toFilter(input: {
  status?: ProductFilter['status'];
  type?: ProductFilter['type'];
  categoryId?: string | undefined;
  isPublished?: boolean | undefined;
  isFeatured?: boolean | undefined;
  tag?: string | undefined;
  text?: string | undefined;
  collectionId?: string | undefined;
}): ProductFilter {
  return {
    ...(input.status === undefined ? {} : { status: input.status }),
    ...(input.type === undefined ? {} : { type: input.type }),
    ...(input.categoryId === undefined ? {} : { categoryId: asId(input.categoryId) }),
    ...(input.isPublished === undefined ? {} : { isPublished: input.isPublished }),
    ...(input.isFeatured === undefined ? {} : { isFeatured: input.isFeatured }),
    ...(input.tag === undefined ? {} : { tag: input.tag }),
    ...(input.text === undefined ? {} : { text: input.text }),
    ...(input.collectionId === undefined ? {} : { collectionId: asId(input.collectionId) }),
  };
}

/** Names from the root to the product's category, or null when uncategorised or unknown. */
function trailOf(
  categoryId: string | null,
  byId: ReadonlyMap<string, CategoryProps>,
): string[] | null {
  if (categoryId === null) return null;
  const leaf = byId.get(categoryId);
  if (leaf === undefined) return null;
  const names = leaf.path.split(CATEGORY_PATH_SEPARATOR).map((id) => byId.get(id)?.name);
  return names.every((n): n is string => n !== undefined) ? names : null;
}
