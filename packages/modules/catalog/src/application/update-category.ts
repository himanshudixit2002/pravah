import { asId, err, ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { loadCategory, requireMember, requireVersion } from './access';
import { PERMISSIONS, type CatalogDeps } from './deps';
import { toCategoryDto } from './dto';
import { parseInput } from './validate';
import {
  UpdateCategoryInputSchema,
  type CategoryDto,
  type UpdateCategoryInput,
} from '../contracts/category';
import { CatalogErrors } from '../domain/errors';

/** Renames or re-labels a category; moving it is `MoveCategory`. */
export class UpdateCategoryUseCase {
  constructor(private readonly deps: Pick<CatalogDeps, 'categories'>) {}

  async execute(input: UpdateCategoryInput, ctx: ActorContext): AsyncResult<CategoryDto> {
    const member = requireMember(ctx, PERMISSIONS.manage);
    if (!member.ok) return member;
    const parsed = parseInput(UpdateCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const patch = parsed.value;
    const loaded = await loadCategory(this.deps, member.value, patch.categoryId);
    if (!loaded.ok) return loaded;
    const category = loaded.value;
    const version = requireVersion(category, patch.expectedVersion);
    if (!version.ok) return version;
    if (patch.slug !== undefined && patch.slug !== category.snapshot().slug) {
      const taken = await this.deps.categories.slugExists(
        member.value,
        category.parentId,
        patch.slug,
        category.id,
      );
      if (!taken.ok) return taken;
      if (taken.value) return err(CatalogErrors.SlugTaken({ slug: patch.slug }));
    }
    const updated = category.update(
      {
        name: patch.name,
        slug: patch.slug,
        sortOrder: patch.sortOrder,
        imageFileId:
          patch.imageFileId === undefined
            ? undefined
            : patch.imageFileId === null
              ? null
              : asId(patch.imageFileId),
        platformCategoryKey: patch.platformCategoryKey,
      },
      ctx.actorId,
      ctx.clock.now(),
    );
    if (!updated.ok) return updated;
    const saved = await this.deps.categories.save(category);
    if (!saved.ok) return saved;
    return ok(toCategoryDto(saved.value.snapshot()));
  }
}
