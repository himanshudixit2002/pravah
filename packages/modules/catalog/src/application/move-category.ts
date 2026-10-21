import { asId, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCategoryDto } from './dto';
import { parseInput } from './validate';
import {
  MoveCategoryInputSchema,
  type CategoryDto,
  type MoveCategoryInput,
} from '../contracts/category';
import { descendantsOf, planMove } from '../domain/category';

/**
 * Re-parents a category with its whole subtree. Cycles and depth are checked against the live
 * tree here; the repository re-paths every descendant atomically.
 */
export class MoveCategoryUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'categories'>) {}

  async execute(input: MoveCategoryInput, ctx: ActorContext): AsyncResult<CategoryDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(MoveCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const loaded = await loadCategory(this.deps, organizationId, parsed.value.categoryId);
    if (!loaded.ok) return loaded;
    const category = loaded.value.snapshot();
    let parent = null;
    if (parsed.value.newParentId !== null) {
      const found = await loadCategory(this.deps, organizationId, parsed.value.newParentId);
      if (!found.ok) return found;
      parent = found.value.snapshot();
    }
    if (category.parentId === (parent === null ? null : parent.id)) {
      return ok(toCategoryDto(category));
    }
    const all = await this.deps.categories.listAll(organizationId);
    if (!all.ok) return all;
    const plan = planMove(category, parent, descendantsOf(category, all.value));
    if (!plan.ok) return plan;
    const moved = await this.deps.categories.move(
      organizationId,
      category.id,
      parent === null ? null : asId(parent.id),
    );
    if (!moved.ok) return moved;
    return ok(toCategoryDto(moved.value.snapshot()));
  }
}
