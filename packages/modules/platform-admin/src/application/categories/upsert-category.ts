import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { validateCategoryDraft } from '../../domain/category';
import {
  UpsertCategoryInputSchema,
  type CategoryDto,
  type UpsertCategoryInput,
} from '../../contracts/categories';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toCategoryDto } from '../dto';
import { parseInput } from '../validate';

/**
 * Creates a category or edits one (names, icon, parent, order, active flag). Keys never change:
 * organizations and the catalog store them. The tree rules (parent exists, no cycle, at most three
 * levels) are checked against the current taxonomy here and again in `admin_upsert_category`.
 */
export class UpsertCategoryUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'categories'>) {}

  async execute(input: UpsertCategoryInput, ctx: ActorContext): AsyncResult<CategoryDto> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(UpsertCategoryInputSchema, input);
    if (!parsed.ok) return parsed;
    const existing = await this.deps.categories.list({ includeInactive: true });
    if (!existing.ok) return existing;
    const category = validateCategoryDraft(parsed.value, existing.value);
    if (!category.ok) return category;
    const saved = await this.deps.categories.upsert(
      category.value,
      parsed.value.expectedVersion,
      writeMeta(ctx, admin.value),
    );
    if (!saved.ok) return saved;
    return ok(toCategoryDto(saved.value));
  }
}
