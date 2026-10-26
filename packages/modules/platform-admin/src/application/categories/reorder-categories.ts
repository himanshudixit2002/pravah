import { ok, type ActorContext, type AsyncResult } from '@pravah/kernel';
import { planReorder } from '../../domain/category';
import {
  ReorderCategoriesInputSchema,
  type CategoryDto,
  type ReorderCategoriesInput,
} from '../../contracts/categories';
import { requireAdmin, writeMeta } from '../access';
import { type PlatformAdminDeps } from '../deps';
import { toCategoryDto } from '../dto';
import { parseInput } from '../validate';

/** Reorders one sibling group (drag and drop in the taxonomy editor); every sibling exactly once. */
export class ReorderCategoriesUseCase {
  constructor(private readonly deps: Pick<PlatformAdminDeps, 'categories'>) {}

  async execute(
    input: ReorderCategoriesInput,
    ctx: ActorContext,
  ): AsyncResult<readonly CategoryDto[]> {
    const admin = requireAdmin(ctx);
    if (!admin.ok) return admin;
    const parsed = parseInput(ReorderCategoriesInputSchema, input);
    if (!parsed.ok) return parsed;
    const existing = await this.deps.categories.list({ includeInactive: true });
    if (!existing.ok) return existing;
    const plan = planReorder(existing.value, parsed.value.parentKey, parsed.value.orderedKeys);
    if (!plan.ok) return plan;
    const saved = await this.deps.categories.reorder(
      parsed.value.parentKey,
      parsed.value.orderedKeys,
      writeMeta(ctx, admin.value),
    );
    if (!saved.ok) return saved;
    return ok(saved.value.map(toCategoryDto));
  }
}
