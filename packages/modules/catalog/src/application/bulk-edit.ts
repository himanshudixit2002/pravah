import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, mutationMeta, requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toTaxPatch } from './mappers';
import { parseInput } from './validate';
import { BulkEditInputSchema, type BulkEditInput, type BulkEditOutput } from '../contracts/bulk';
import { isEmptyPatch, type BulkEditPatch } from '../domain/bulk-edit';
import { CatalogErrors } from '../domain/errors';
import { validateTags } from '../domain/product-details';

/**
 * Applies one patch (price %, tax, category, tags, status) to up to 500 selected products. Each
 * product is validated on its own: an invariant breach skips that product with a reason and the
 * rest still change.
 */
export class BulkEditUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'products' | 'categories' | 'ids'>) {}

  async execute(input: BulkEditInput, ctx: ActorContext): AsyncResult<BulkEditOutput> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(BulkEditInputSchema, input);
    if (!parsed.ok) return parsed;
    const raw = parsed.value.patch;
    // an invalid tag fails the whole request up front, as catalog_bulk_edit does, instead of
    // skipping every product one by one
    const addTags = raw.addTags === undefined ? undefined : validateTags(raw.addTags);
    if (addTags !== undefined && !addTags.ok) return addTags;
    const patch: BulkEditPatch = {
      ...(raw.price === undefined
        ? {}
        : {
            price: {
              field: raw.price.field,
              percent: raw.price.percent,
              rounding: raw.price.rounding,
            },
          }),
      ...(raw.tax === undefined ? {} : { tax: toTaxPatch(raw.tax) }),
      ...(raw.categoryId === undefined
        ? {}
        : { categoryId: raw.categoryId === null ? null : asId(raw.categoryId) }),
      ...(addTags === undefined ? {} : { addTags: addTags.value }),
      ...(raw.removeTags === undefined ? {} : { removeTags: raw.removeTags }),
      ...(raw.status === undefined ? {} : { status: raw.status }),
    };
    if (isEmptyPatch(patch)) return err(CatalogErrors.EmptyPatch());
    if (raw.categoryId !== undefined && raw.categoryId !== null) {
      const category = await loadCategory(this.deps, organizationId, raw.categoryId);
      if (!category.ok) return category;
    }
    const ids = [...new Set(parsed.value.productIds)].map((id) => asId<'ProductId'>(id));
    const outcomes = await this.deps.products.bulkEdit(
      organizationId,
      ids,
      patch,
      mutationMeta(ctx, this.deps.ids),
    );
    if (!outcomes.ok) return outcomes;
    return ok({
      updated: outcomes.value.filter((o) => o.status === 'updated').length,
      skipped: outcomes.value.filter((o) => o.status === 'skipped').length,
      outcomes: outcomes.value.map((o) => ({
        productId: o.productId,
        status: o.status,
        reason: o.reason,
      })),
    });
  }
}
