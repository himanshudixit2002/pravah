import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { parseInput } from './validate';
import {
  DeleteCategoryInputSchema,
  type CategoryRemovalDto,
  type DeleteCategoryInput,
} from '../contracts/category';
import { isDescendantPath } from '../domain/category';
import { CatalogErrors } from '../domain/errors';

/** Soft-deletes a category subtree and reassigns its products (to another category or none). */
export class DeleteCategoryUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'categories'>) {}

  async execute(input: DeleteCategoryInput, ctx: ActorContext): AsyncResult<CategoryRemovalDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(DeleteCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadCategory(this.deps, organizationId, parsed.value.categoryId);
    if (!loaded.ok) return loaded;
    const category = loaded.value.snapshot();
    if (parsed.value.reassignTo !== null) {
      const target = await loadCategory(this.deps, organizationId, parsed.value.reassignTo);
      if (!target.ok) return target;
      const path = target.value.path;
      if (path === category.path || isDescendantPath(path, category.path)) {
        return err(
          CatalogErrors.CategoryCycle(
            { categoryId: category.id, reassignTo: parsed.value.reassignTo },
            'Products cannot be moved into the category being deleted',
          ),
        );
      }
    }
    const removed = await this.deps.categories.remove(
      organizationId,
      category.id,
      parsed.value.reassignTo === null ? null : asId(parsed.value.reassignTo),
    );
    if (!removed.ok) return removed;
    return ok({
      deletedCategories: removed.value.deletedCategories,
      reassignedProducts: removed.value.reassignedProducts,
    });
  }
}
