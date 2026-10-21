import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, requireMember } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCategoryDto } from './dto';
import { chooseSlug } from './mappers';
import { parseInput } from './validate';
import {
  CreateCategoryInputSchema,
  type CategoryDto,
  type CreateCategoryInput,
} from '../contracts/category';
import { Category } from '../domain/category';
import { CatalogErrors } from '../domain/errors';

/** Adds a category node (root or under a parent, at most four levels deep). */
export class CreateCategoryUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'categories' | 'ids'>) {}

  async execute(input: CreateCategoryInput, ctx: ActorContext): AsyncResult<CategoryDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const organizationId = member.value;
    const parsed = parseInput(CreateCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    let parent = null;
    if (parsed.value.parentId !== null) {
      const found = await loadCategory(this.deps, organizationId, parsed.value.parentId);
      if (!found.ok) return found;
      parent = found.value.snapshot();
    }
    const parentId = parent === null ? null : parent.id;
    const slug = await chooseSlug(
      (candidate) => this.deps.categories.slugExists(organizationId, parentId, candidate),
      parsed.value.slug,
      parsed.value.name,
      (taken) => err(CatalogErrors.SlugTaken({ slug: taken, parentId })),
    );
    if (!slug.ok) return slug;
    const category = Category.create({
      id: this.deps.ids.next(),
      organizationId,
      name: parsed.value.name,
      slug: slug.value,
      parent,
      sortOrder: parsed.value.sortOrder,
      imageFileId: parsed.value.imageFileId === null ? null : asId(parsed.value.imageFileId),
      platformCategoryKey: parsed.value.platformCategoryKey,
      actorId: ctx.actorId,
      now: ctx.clock.now(),
    });
    if (!category.ok) return category;
    const inserted = await this.deps.categories.insert(category.value);
    if (!inserted.ok) return inserted;
    return ok(toCategoryDto(inserted.value.snapshot()));
  }
}
