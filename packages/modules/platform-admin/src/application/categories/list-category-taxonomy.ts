import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { buildCategoryTree, flattenCategoryKeys } from '../../domain/category';
import {
  ListCategoryTaxonomyInputSchema,
  type CategoryTaxonomyDto,
  type ListCategoryTaxonomyInput,
} from '../../contracts/categories';
import { type PlatformAdminDeps } from '../deps';
import { toCategoryNodeDto } from '../dto';
import { parseInput } from '../validate';

/**
 * The category tree. Public (marketplace filters, onboarding pickers, anonymous visitors): active
 * categories only. Platform admins may ask for inactive ones too, for the taxonomy editor.
 */
export class ListCategoryTaxonomyQuery {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'categories'>) {}

  async execute(
    input: ListCategoryTaxonomyInput,
    ctx: ActorContext,
  ): AsyncResult<CategoryTaxonomyDto> {
    const parsed = parseInput(ListCategoryTaxonomyInputSchema, input);
    if (!parsed.ok) return parsed;
    const includeInactive = parsed.value.includeInactive && ctx.isPlatformAdmin;
    const categories = await this.deps.categories.list({ includeInactive });
    if (!categories.ok) return categories;
    const tree = buildCategoryTree(categories.value, { activeOnly: !includeInactive });
    return ok({ nodes: tree.map(toCategoryNodeDto), keys: flattenCategoryKeys(tree) });
  }
}
