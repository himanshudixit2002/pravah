import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { requireMember } from '../access';
import { PERMISSIONS, type CatalogDeps } from '../deps';
import { toCategoryDto } from '../dto';
import { parseInput } from '../validate';
import { type CategoryDto } from '../../contracts/category';
import { ListCategoriesInputSchema, type ListCategoriesInput } from '../../contracts/queries';

/** Every live category, ordered by path (parents before children) then sort order. */
export class ListCategoriesQuery {
  constructor(private readonly deps: Pick<CatalogDeps, 'categories'>) {}

  async execute(input: ListCategoriesInput, ctx: ActorContext): AsyncResult<CategoryDto[]> {
    const member = requireMember(ctx, PERMISSIONS.view);
    if (!member.ok) return member;
    const parsed = parseInput(ListCategoriesInputSchema, input);
    if (!parsed.ok) return parsed;
    const all = await this.deps.categories.listAll(member.value);
    if (!all.ok) return all;
    return ok(all.value.map(toCategoryDto));
  }
}
